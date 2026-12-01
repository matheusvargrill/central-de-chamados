// Vercel Serverless Function: envia avisos por email via Microsoft Graph (Outlook / Microsoft 365)
// POST /api/notify  { type: 'created' | 'updated' | 'comment', ticketId }
// Header: Authorization: Bearer <token do Supabase do usuário logado>
import { createClient } from '@supabase/supabase-js'

const DOMAINS = ['@varandagrill.com.br', '@intermezzogourmet.com.br']
const emailAllowed = (e) => DOMAINS.includes('@' + String(e || '').toLowerCase().split('@')[1])
const ST = { aberto: 'Aberto', andamento: 'Em andamento', aguardando: 'Aguardando solicitante', resolvido: 'Resolvido' }
const PRI = { baixa: 'Baixa', media: 'Média', alta: 'Alta', urgente: 'Urgente' }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

async function graphToken() {
  const r = await fetch(`https://login.microsoftonline.com/${process.env.MS_TENANT_ID}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.MS_CLIENT_ID,
      client_secret: process.env.MS_CLIENT_SECRET,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials'
    })
  })
  if (!r.ok) throw new Error('Falha ao obter token Microsoft: ' + (await r.text()))
  return (await r.json()).access_token
}

async function sendMail(token, to, subject, html) {
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(process.env.MAIL_SENDER)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject,
        body: { contentType: 'HTML', content: html },
        toRecipients: to.map((address) => ({ emailAddress: { address } }))
      },
      saveToSentItems: false
    })
  })
  if (!r.ok) throw new Error('Falha ao enviar email: ' + (await r.text()))
}

function template({ heading, intro, t, message, link }) {
  return `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;color:#0b0d0f">
  <div style="background:#0b0d0f;color:#fff;padding:16px 20px"><span style="color:#e8251a">■</span> TI · Grupo Varanda</div>
  <div style="padding:20px;border:1px solid #d5dbe0;border-top:0">
    <h2 style="margin:0 0 8px;font-size:20px">${esc(heading)}</h2>
    <p style="margin:0 0 16px">${esc(intro)}</p>
    <table style="font-size:14px;border-collapse:collapse">
      <tr><td style="color:#4b5560;padding:3px 12px 3px 0">Chamado</td><td><b>${esc(t.code)}</b> — ${esc(t.title)}</td></tr>
      <tr><td style="color:#4b5560;padding:3px 12px 3px 0">Status</td><td>${esc(ST[t.status])}</td></tr>
      <tr><td style="color:#4b5560;padding:3px 12px 3px 0">Prioridade</td><td>${esc(PRI[t.priority])}</td></tr>
      <tr><td style="color:#4b5560;padding:3px 12px 3px 0">Departamento</td><td>${esc(t.department)}</td></tr>
      <tr><td style="color:#4b5560;padding:3px 12px 3px 0">Responsável</td><td>${esc(t.assignee?.full_name || t.assignee?.email || 'A definir')}</td></tr>
    </table>
    ${message ? `<div style="margin-top:16px;padding:12px 14px;background:#eef1f3;border-left:3px solid #1d5fd1;white-space:pre-wrap">${esc(message)}</div>` : ''}
    <p style="margin:20px 0 0"><a href="${esc(link)}" style="background:#0b0d0f;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block">Abrir o chamado</a></p>
  </div></div>`
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' })
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '')
    const { type, ticketId } = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}
    if (!token || !['created', 'updated', 'comment'].includes(type) || !ticketId) return res.status(400).json({ error: 'Requisição inválida' })

    const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
    const { data: u } = await sb.auth.getUser(token)
    const caller = u?.user
    if (!caller || !emailAllowed(caller.email)) return res.status(401).json({ error: 'Não autorizado' })

    const { data: me } = await sb.from('profiles').select('id, role, full_name, email').eq('id', caller.id).single()
    const { data: t } = await sb.from('tickets')
      .select('*, requester:profiles!tickets_requester_id_fkey(id,full_name,email), assignee:profiles!tickets_assignee_id_fkey(id,full_name,email)')
      .eq('id', ticketId).single()
    if (!me || !t) return res.status(404).json({ error: 'Chamado não encontrado' })
    const isAdmin = me.role === 'admin'
    if (!isAdmin && t.requester_id !== me.id) return res.status(403).json({ error: 'Sem acesso a este chamado' })

    const admins = async () => {
      const { data } = await sb.from('profiles').select('email').eq('role', 'admin')
      return (data || []).map((a) => a.email).filter((e) => e !== me.email)
    }
    const link = `${process.env.APP_URL || ''}/#/chamado/${t.id}`
    let to = [], subject = '', html = ''

    if (type === 'created') {
      to = await admins()
      subject = `[${t.code}] Novo chamado: ${t.title}`
      html = template({ heading: 'Novo chamado aberto', intro: `${t.requester?.full_name || t.requester?.email} (${t.department}) abriu um chamado.`, t, message: t.description, link })
    } else if (type === 'updated') {
      if (!isAdmin || t.requester_id === me.id) return res.status(200).json({ sent: 0 })
      to = [t.requester.email]
      subject = `[${t.code}] Seu chamado foi atualizado — ${ST[t.status]}`
      html = template({ heading: 'Seu chamado foi atualizado', intro: `Olá, ${t.requester.full_name || ''}. A equipe de TI atualizou seu chamado.`, t, link })
    } else {
      const { data: c } = await sb.from('ticket_comments').select('body, images').eq('ticket_id', t.id).eq('author_id', me.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
      const n = c?.images?.length || 0
      if (c && n) c.body += `\n\n📎 ${n === 1 ? '1 imagem anexada' : n + ' imagens anexadas'}: veja no sistema.`
      if (isAdmin && t.requester_id !== me.id) {
        to = [t.requester.email]
        subject = `[${t.code}] Nova resposta da TI`
        html = template({ heading: 'A TI respondeu seu chamado', intro: `${me.full_name || me.email} escreveu:`, t, message: c?.body, link })
      } else {
        to = t.assignee?.email && t.assignee.email !== me.email ? [t.assignee.email] : await admins()
        subject = `[${t.code}] Novo comentário do solicitante`
        html = template({ heading: 'Novo comentário no chamado', intro: `${me.full_name || me.email} escreveu:`, t, message: c?.body, link })
      }
    }

    to = [...new Set(to.filter(Boolean))]
    if (!to.length) return res.status(200).json({ sent: 0 })
    await sendMail(await graphToken(), to, subject, html)
    return res.status(200).json({ sent: to.length })
  } catch (e) {
    console.error(e)
    return res.status(500).json({ error: 'Falha ao enviar o aviso' })
  }
}
