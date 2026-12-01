import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, DOMAINS_TEXT, emailAllowed, TICKET_SELECT, ROLES, isOpen, isUnread, managerScope, inManagerScope } from './lib.js'
import Login from './pages/Login.jsx'
import NewTicket from './pages/NewTicket.jsx'
import TicketList from './pages/TicketList.jsx'
import TicketDrawer from './pages/TicketDrawer.jsx'
import Dashboard from './pages/Dashboard.jsx'
import ExportBox from './pages/ExportBox.jsx'
import Team from './pages/Team.jsx'

const VIEWS = ['novo', 'meus', 'acompanhamento', 'fila', 'painel', 'equipe']

function readHash() {
  const h = location.hash.replace(/^#\/?/, '')
  const m = h.match(/^chamado\/(\d+)$/)
  if (m) return { view: null, open: Number(m[1]) }
  return { view: VIEWS.includes(h) ? h : null, open: null }
}

export default function App() {
  const [session, setSession] = useState(undefined)
  const [profile, setProfile] = useState(null)
  const [authError, setAuthError] = useState('')
  const [tickets, setTickets] = useState(null)
  const [departments, setDepartments] = useState([])
  const [view, setView] = useState('novo')
  const [openId, setOpenId] = useState(null)
  const [toast, setToast] = useState('')
  const [, tick] = useState(0)
  const timer = useRef(null)

  const admin = profile?.role === 'admin'
  const gestor = profile?.role === 'gestor'

  // ---------- autenticação ----------
  useEffect(() => {
    // erro devolvido pelo login (ex.: email fora do domínio)
    const q = new URLSearchParams(location.search + '&' + location.hash.replace(/^#/, ''))
    const e = q.get('error_description')
    if (e) {
      setAuthError(/database error/i.test(e) ? `Acesso permitido apenas para contas ${DOMAINS_TEXT}.` : e)
      history.replaceState(null, '', location.pathname)
    }
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) { setProfile(null); return }
    const email = (session.user.email || '').toLowerCase()
    if (!emailAllowed(email)) {
      setAuthError(`Acesso permitido apenas para contas ${DOMAINS_TEXT}.`)
      supabase.auth.signOut()
      return
    }
    supabase.from('profiles').select('*').eq('id', session.user.id).single()
      .then(({ data, error }) => {
        if (error || !data) setAuthError('Não foi possível carregar seu perfil. Tente entrar novamente.')
        else setProfile(data)
      })
  }, [session])

  // ---------- dados ----------
  const loadTickets = useCallback(async () => {
    const { data, error } = await supabase.from('tickets').select(TICKET_SELECT).order('created_at', { ascending: false }).limit(5000)
    if (error) setToast('Não foi possível carregar os chamados.')
    else setTickets(data)
  }, [])

  const loadDepartments = useCallback(async () => {
    const { data } = await supabase.from('departments').select('*').order('name')
    setDepartments(data || [])
  }, [])

  useEffect(() => {
    if (!profile) return
    loadTickets(); loadDepartments()
    const ch = supabase.channel('tickets-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tickets' }, () => {
        clearTimeout(timer.current)
        timer.current = setTimeout(loadTickets, 400)
      })
      .subscribe()
    const every = setInterval(() => tick((n) => n + 1), 60000) // atualiza "há x min"
    return () => { supabase.removeChannel(ch); clearInterval(every) }
  }, [profile, loadTickets, loadDepartments])

  // ---------- navegação ----------
  useEffect(() => {
    if (!profile) return
    const apply = () => {
      const { view: v, open } = readHash()
      if (open) { setOpenId(open); setView((cur) => cur) }
      else if (v && (admin ? v !== 'acompanhamento' : gestor ? ['novo', 'meus', 'acompanhamento'].includes(v) : ['novo', 'meus'].includes(v))) setView(v)
      else setView(admin ? 'fila' : gestor ? 'acompanhamento' : 'novo')
    }
    apply()
    window.addEventListener('hashchange', apply)
    return () => window.removeEventListener('hashchange', apply)
  }, [profile, admin, gestor])

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 4500); return () => clearTimeout(t) } }, [toast])

  const go = (v) => { location.hash = '#/' + v }
  const open = (id) => { setOpenId(id) }
  const close = useCallback(() => { setOpenId(null); if (/chamado/.test(location.hash)) history.replaceState(null, '', '#/' + view) }, [view])

  if (session === undefined) return null
  if (!session || !profile) return <Login error={authError} loading={!!session && !authError} />

  const all = tickets || []
  const mine = all.filter((t) => t.requester_id === profile.id)
  const openAll = all.filter(isOpen)
  const scoped = gestor ? all.filter((t) => inManagerScope(profile, t)) : []
  const scopeDepts = managerScope(profile)
  const readout = admin ? openAll.length : gestor ? scoped.filter(isOpen).length : mine.filter(isOpen).length
  const readoutLabel = admin ? 'chamados abertos na fila'
    : gestor ? (scopeDepts.length ? 'em aberto nos seus departamentos' : 'chamados em aberto na empresa')
    : readout === 1 ? 'chamado seu em aberto' : 'chamados seus em aberto'
  const unreadMine = mine.filter(isUnread).length
  const unreadQueue = admin ? all.filter((t) => t.requester_id !== profile.id && isUnread(t)).length : 0
  const unreadScope = gestor ? scoped.filter((t) => t.requester_id !== profile.id && isUnread(t)).length : 0

  const tabs = [
    ['novo', 'Novo chamado'],
    ['meus', 'Meus chamados', unreadMine],
    ...(gestor ? [['acompanhamento', 'Acompanhamento', unreadScope]] : []),
    ...(admin ? [['fila', 'Fila de atendimento', unreadQueue], ['painel', 'Painel'], ['equipe', 'Equipe e departamentos']] : [])
  ]

  return (
    <>
      <header className="top">
        <div className="toprow">
          <div>
            <div className="brand"><b>■</b> TI · Grupo Varanda</div>
            <h1>Central de chamados</h1>
            <div className="me">
              <span>{profile.full_name || profile.email}{profile.role !== 'user' ? ' · ' + ROLES[profile.role] : ''}</span>
              <button className="out" onClick={() => supabase.auth.signOut()}>Sair</button>
            </div>
          </div>
          <div className="readout">
            <div className={'n' + (admin && openAll.some((t) => t.priority === 'urgente') ? ' hot' : '')}>{tickets ? readout : '–'}</div>
            <div className="l">{readoutLabel}</div>
          </div>
        </div>
        <nav className="tabs">
          {tabs.map(([k, l, b]) => (
            <a key={k} href={'#/' + k} aria-current={view === k ? 'page' : undefined} onClick={(e) => { e.preventDefault(); go(k) }}>
              {l}{b ? <span className="badge">{b}</span> : null}
            </a>
          ))}
        </nav>
      </header>
      <main>
        {view === 'novo' && (
          <NewTicket profile={profile} departments={departments} onCreated={(t) => { loadTickets(); setToast(`Chamado ${t.code} aberto.`) }} />
        )}
        {view === 'meus' && <TicketList title="Meus chamados" tickets={mine} loading={!tickets} onOpen={open} mode="mine" />}
        {view === 'fila' && admin && (
          <TicketList title="Fila de atendimento" tickets={all} loading={!tickets} onOpen={open} mode="queue" me={profile.id} departments={departments} />
        )}
        {view === 'acompanhamento' && gestor && <ExportBox me={profile} scope={scopeDepts} />}
        {view === 'acompanhamento' && gestor && (
          <TicketList title="Acompanhamento" tickets={scoped} loading={!tickets} onOpen={open} mode="watch" me={profile.id}
            departments={departments.filter((d) => !scopeDepts.length || scopeDepts.includes(d.name))} scope={scopeDepts} />
        )}
        {view === 'painel' && admin && <Dashboard tickets={all} me={profile} />}
        {view === 'equipe' && admin && <Team me={profile} departments={departments} reloadDepartments={loadDepartments} />}
      </main>
      {openId && (
        <TicketDrawer id={openId} profile={profile} admin={admin} onClose={close} onChanged={loadTickets} toast={setToast} />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  )
}
