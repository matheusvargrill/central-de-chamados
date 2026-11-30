import { useState } from 'react'
import { CATS, PRI, ST, ago, who, isOpen, isUnread, ms } from '../lib.js'

function Row({ t, showReq, onOpen }) {
  return (
    <button className="tk" type="button" onClick={() => onOpen(t.id)}>
      <span className="code">{t.code}</span>
      <span className="t">{isUnread(t) && <span className="dot" title="Atualização nova" />}{t.title}</span>
      <span className={'pill s-' + t.status}>{ST[t.status]}</span>
      <span className="sub">
        <span className={'pill p-' + t.priority}>{PRI[t.priority]?.l}</span>
        {showReq && <span>{who(t.requester)}</span>}
        <span>{t.department}</span>
        <span>{t.category}</span>
        <span>{t.assignee ? 'Com ' + who(t.assignee) : 'Sem responsável'}</span>
        <span>{ago(t.created_at)}</span>
      </span>
    </button>
  )
}

export default function TicketList({ title, tickets, loading, onOpen, mode, me, departments = [] }) {
  const queue = mode === 'queue'
  const [f, setF] = useState(queue ? 'ativos' : 'ativos')
  const [q, setQ] = useState('')
  const [dept, setDept] = useState('')
  const [cat, setCat] = useState('')
  const openN = tickets.filter(isOpen).length

  const chips = queue
    ? [['ativos', `Em aberto (${openN})`], ['meus', 'Comigo'], ['sem', 'Sem responsável'], ['urgentes', 'Alta / urgente'], ['resolvidos', 'Resolvidos'], ['todos', 'Todos']]
    : [['ativos', 'Em aberto'], ['resolvidos', 'Resolvidos'], ['todos', 'Todos']]

  const s = q.trim().toLowerCase()
  const list = tickets.filter((t) => {
    if (dept && t.department !== dept) return false
    if (cat && t.category !== cat) return false
    if (f === 'ativos' && !isOpen(t)) return false
    if (f === 'resolvidos' && isOpen(t)) return false
    if (f === 'meus' && (t.assignee_id !== me || !isOpen(t))) return false
    if (f === 'sem' && (t.assignee_id || !isOpen(t))) return false
    if (f === 'urgentes' && (!isOpen(t) || !['alta', 'urgente'].includes(t.priority))) return false
    if (s && ![t.code, t.title, t.description, who(t.requester), t.requester?.email, t.department, t.location, t.category].join(' ').toLowerCase().includes(s)) return false
    return true
  })
  if (queue) {
    list.sort((a, b) => isOpen(a) !== isOpen(b) ? (isOpen(a) ? -1 : 1)
      : isOpen(a) ? (PRI[b.priority].r - PRI[a.priority].r) || ms(a.created_at) - ms(b.created_at)
      : ms(b.resolved_at) - ms(a.resolved_at))
  }

  return (
    <section>
      <h2 className="sec">{title}</h2>
      {queue && (
        <div className="bar">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por código, assunto, solicitante…" />
          <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Departamento">
            <option value="">Todos os departamentos</option>
            {departments.map((d) => <option key={d.id}>{d.name}</option>)}
          </select>
          <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Categoria">
            <option value="">Todas as categorias</option>
            {CATS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
      )}
      <div className="bar"><div className="chips">
        {chips.map(([k, l]) => <button key={k} type="button" className="chip" aria-pressed={f === k} onClick={() => setF(k)}>{l}</button>)}
      </div></div>
      <div className="list">
        {loading ? <div className="empty">Carregando…</div>
          : list.length ? list.map((t) => <Row key={t.id} t={t} showReq={queue} onOpen={onOpen} />)
          : <div className="empty">{queue ? 'Nenhum chamado com esses filtros.' : f === 'ativos' ? 'Nenhum chamado em aberto. Precisa de ajuda? Use “Novo chamado”.' : 'Nada por aqui ainda.'}</div>}
      </div>
    </section>
  )
}
