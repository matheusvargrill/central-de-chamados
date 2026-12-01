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
