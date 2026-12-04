import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
)

export const DOMAINS = ['@varandagrill.com.br', '@intermezzogourmet.com.br']
export const DOMAINS_TEXT = DOMAINS.join(' ou ')
export const emailAllowed = (e) => { const d = '@' + String(e || '').toLowerCase().split('@')[1]; return DOMAINS.includes(d) }

export const CATS = [
  'Computador / notebook', 'PDV / caixa', 'Impressora', 'Internet / rede / Wi-Fi',
  'Email / Microsoft 365', 'Sistema ERP (Agrosys)', 'Acessos e senhas',
  'Telefonia / celular', 'Software / instalação', 'Outro'
]
export const UNITS = [
  'Varanda JK', 'Varanda Faria Lima', 'Varanda Jardins', 'Intermezzo Loja', 'Intermezzo Industria'
]
export const PRI = { baixa: { l: 'Baixa', r: 1 }, media: { l: 'Média', r: 2 }, alta: { l: 'Alta', r: 3 }, urgente: { l: 'Urgente', r: 4 } }
export const ST = { aberto: 'Aberto', andamento: 'Em andamento', aguardando: 'Aguardando solicitante', resolvido: 'Resolvido' }
export const DAY = 864e5
export const ROLES = { user: 'Colaborador', gestor: 'Gestor', admin: 'Administrador de TI' }

// Gestor sem departamentos marcados acompanha todos
export const managerScope = (p) => (p?.manager_departments || [])
export const inManagerScope = (p, t) => { const d = managerScope(p); return !d.length || d.includes(t.department) }

export const TICKET_SELECT =
  '*, requester:profiles!tickets_requester_id_fkey(id,full_name,email), assignee:profiles!tickets_assignee_id_fkey(id,full_name,email)'

export const ms = (d) => (d ? new Date(d).getTime() : 0)
export const fmt = (d) => d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–'
export const ago = (d) => {
  const m = Math.round((Date.now() - ms(d)) / 6e4)
  if (m < 60) return 'há ' + Math.max(m, 1) + ' min'
  const h = Math.round(m / 60)
  if (h < 48) return 'há ' + h + ' h'
  return 'há ' + Math.round(h / 24) + ' dias'
}
export const dur = (x) => {
  const h = x / 36e5
  return h < 1 ? Math.round(x / 6e4) + ' min' : h < 48 ? h.toFixed(1).replace('.', ',') + ' h' : (h / 24).toFixed(1).replace('.', ',') + ' dias'
}
export const who = (p) => (p && (p.full_name || p.email)) || '—'
export const isOpen = (t) => t.status !== 'resolvido'

// "Novidade" = chamado atualizado depois da última vez que você o abriu
const KEY = 'vg-seen'
let seen = {}
try { seen = JSON.parse(localStorage.getItem(KEY) || '{}') } catch { /* sem storage */ }
export const markSeen = (id) => { seen[id] = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(seen)) } catch { /* ignore */ } }
export const isUnread = (t) => ms(t.updated_at) > (seen[t.id] || 0) + 1500

// Avisa por email (função /api/notify na Vercel). Nunca bloqueia a tela.
export async function notify(type, ticketId) {
  try {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (!token) return false
    const r = await fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ type, ticketId })
    })
    return r.ok
  } catch {
    return false
  }
}

// ---------- Imagens dos chamados (bucket privado "anexos" no Supabase Storage) ----------
export const IMG_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const IMG_MAX_MB = 5
export const IMG_MAX_COUNT = 6

// Separa os arquivos aceitos dos recusados (tipo, tamanho, quantidade)
export function pickImages(files, already = 0) {
  const ok = [], bad = []
  for (const f of files) {
    if (!IMG_TYPES.includes(f.type)) bad.push(`${f.name || 'arquivo'}: só PNG, JPG, GIF ou WEBP`)
    else if (f.size > IMG_MAX_MB * 1048576) bad.push(`${f.name || 'imagem'}: maior que ${IMG_MAX_MB} MB`)
    else if (already + ok.length >= IMG_MAX_COUNT) bad.push(`máximo de ${IMG_MAX_COUNT} imagens por envio`)
    else ok.push(f)
  }
  return { ok, bad: [...new Set(bad)] }
}

// Envia as imagens para anexos/<id do chamado>/<pasta>; devolve os caminhos enviados e quantas falharam
// pasta '' = descrição do chamado; 'c/' = comentários
export async function uploadImages(ticketId, files, folder = '') {
  const paths = []
  let failed = 0
  const stamp = Date.now() + '-' + Math.random().toString(36).slice(2, 8)
  for (const [i, f] of files.entries()) {
    const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')
    const path = `${ticketId}/${folder}${stamp}-${i}.${ext}`
    const { error } = await supabase.storage.from('anexos').upload(path, f, { contentType: f.type, upsert: false })
    if (error) failed++
    else paths.push(path)
  }
  return { paths, failed }
}

// Links temporários (1 hora) para uma lista de caminhos: { caminho: link }
export async function signImages(paths) {
  if (!paths.length) return {}
  const { data } = await supabase.storage.from('anexos').createSignedUrls(paths, 3600)
  return Object.fromEntries((data || []).filter((u) => u.signedUrl).map((u) => [u.path, u.signedUrl]))
}

// Lista as imagens de um chamado com links temporários (1 hora)
export async function listImages(ticketId) {
  const { data, error } = await supabase.storage.from('anexos').list(String(ticketId), { sortBy: { column: 'name', order: 'asc' } })
  if (error || !data?.length) return []
  const paths = data.filter((o) => o.id && !o.name.startsWith('.')).map((o) => `${ticketId}/${o.name}`)
  if (!paths.length) return []
  const urls = await signImages(paths)
  return paths.filter((p) => urls[p]).map((p) => ({ path: p, url: urls[p] }))
}
