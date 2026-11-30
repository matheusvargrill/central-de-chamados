import { useState } from 'react'
import { supabase, CATS, PRI, notify, markSeen } from '../lib.js'

export default function NewTicket({ profile, departments, onCreated }) {
  const empty = { title: '', description: '', department: profile.department || '', location: '', category: '', priority: 'media' }
  const [f, setF] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(null)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const depts = departments.filter((d) => d.active).map((d) => d.name)
  if (f.department && !depts.includes(f.department)) depts.push(f.department)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    const { data, error } = await supabase.from('tickets')
      .insert({ ...f, title: f.title.trim(), description: f.description.trim(), location: f.location.trim() || null, requester_id: profile.id })
      .select('id, code').single()
    setBusy(false)
    if (error) { setErr('Não foi possível abrir o chamado: ' + error.message); return }
    markSeen(data.id)
    setDone(data)
    setF({ ...empty, department: f.department })
    onCreated(data)
    notify('created', data.id)
  }

  return (
    <form className="form" onSubmit={submit}>
      <h2>Abrir um chamado</h2>
      <p className="hint" style={{ margin: 0 }}>Descreva o problema com o máximo de detalhes. A equipe de TI recebe um aviso por email e você acompanha cada atualização em “Meus chamados”.</p>
      <label>Assunto<input value={f.title} onChange={set('title')} maxLength={150} minLength={3} required placeholder="Ex.: Impressora do caixa não imprime" /></label>
      <div className="row2">
        <label>Departamento
          <select value={f.department} onChange={set('department')} required>
            <option value="">Selecione…</option>
            {depts.map((d) => <option key={d}>{d}</option>)}
          </select>
        </label>
        <label>Unidade / local<input value={f.location} onChange={set('location')} maxLength={100} placeholder="Ex.: Loja Centro, escritório" /></label>
      </div>
      <div className="row2">
        <label>Categoria
          <select value={f.category} onChange={set('category')} required>
            <option value="">Selecione…</option>
            {CATS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>Prioridade
          <select value={f.priority} onChange={set('priority')}>
            {Object.entries(PRI).map(([k, v]) => <option key={k} value={k}>{v.l}</option>)}
          </select>
        </label>
      </div>
      <label>Descrição<textarea value={f.description} onChange={set('description')} maxLength={5000} required placeholder="O que aconteceu, desde quando, mensagens de erro, equipamento afetado…" /></label>
      <p className="hint" style={{ margin: 0 }}>Nunca escreva senhas no chamado.</p>
      {err && <div className="note">{err}</div>}
      <div className="btns"><button className="btn red" disabled={busy}>{busy ? 'Enviando…' : 'Abrir chamado'}</button></div>
      {done && <div className="ok">Chamado <b>{done.code}</b> aberto. Acompanhe em <a href="#/meus">Meus chamados</a>.</div>}
    </form>
  )
}
