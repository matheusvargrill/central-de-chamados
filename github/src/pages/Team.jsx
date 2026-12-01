import { useEffect, useState } from 'react'
import { supabase, who, ROLES } from '../lib.js'

export default function Team({ me, departments, reloadDepartments }) {
  const [users, setUsers] = useState([])
  const [q, setQ] = useState('')
  const [name, setName] = useState('')
  const [msg, setMsg] = useState('')

  const load = () => supabase.from('profiles').select('*').order('full_name').then(({ data }) => setUsers(data || []))
  useEffect(() => { load() }, [])

  const setRole = async (u, role) => {
    const patch = role === 'gestor' ? { role } : { role, manager_departments: [] }
    const { error } = await supabase.from('profiles').update(patch).eq('id', u.id)
    setMsg(error ? 'Erro: ' + error.message
      : role === 'gestor' ? `${who(u)} agora é gestor. Escolha abaixo quais departamentos ele acompanha.`
      : `${who(u)} agora é ${ROLES[role].toLowerCase()}.`)
    load()
  }
  const toggleScope = async (u, dept) => {
    const cur = u.manager_departments || []
    const next = cur.includes(dept) ? cur.filter((d) => d !== dept) : [...cur, dept].sort()
    setUsers((list) => list.map((x) => (x.id === u.id ? { ...x, manager_departments: next } : x)))
    const { error } = await supabase.from('profiles').update({ manager_departments: next }).eq('id', u.id)
    if (error) { setMsg('Erro: ' + error.message); load() }
  }
  const addDept = async (e) => {
    e.preventDefault()
    const n = name.trim(); if (!n) return
    const { error } = await supabase.from('departments').insert({ name: n })
    setMsg(error ? 'Erro: ' + error.message : `Departamento “${n}” criado.`)
    setName(''); reloadDepartments()
  }
  const toggleDept = async (d) => {
    await supabase.from('departments').update({ active: !d.active }).eq('id', d.id)
    reloadDepartments()
  }

  const s = q.trim().toLowerCase()
  const list = users.filter((u) => !s || [u.full_name, u.email, u.department, ROLES[u.role]].join(' ').toLowerCase().includes(s))
  const gestores = users.filter((u) => u.role === 'gestor')
  const deptNames = departments.map((d) => d.name)

  return (
    <section>
      <h2 className="sec">Equipe e departamentos</h2>
      {msg && <div className="note">{msg}</div>}
      <div className="grid2">
        <div className="card" style={{ gridColumn: '1 / -1' }}>
          <h3>Pessoas</h3>
          <p className="hint">Todo colaborador aparece aqui depois de entrar pela primeira vez com o email corporativo (@varandagrill.com.br ou @intermezzogourmet.com.br). <b>Administradores</b> veem e atendem todos os chamados. <b>Gestores</b> acompanham os chamados dos departamentos escolhidos, sem poder alterar nada.</p>
          <div className="bar"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar pessoa…" /></div>
          <div className="scroll">
            <table className="users stack">
              <thead><tr><th>Nome</th><th>Email</th><th>Departamento</th><th>Papel</th></tr></thead>
              <tbody>
                {list.map((u) => (
                  <tr key={u.id}>
                    <td data-l="Nome">{who(u)}</td>
                    <td data-l="Email">{u.email}</td>
                    <td data-l="Departamento">{u.department || '–'}</td>
                    <td data-l="Papel">
                      {u.id === me.id ? <span className="hint">{ROLES[u.role]} (você)</span> : (
                        <select value={u.role} onChange={(e) => setRole(u, e.target.value)} aria-label={'Papel de ' + who(u)} style={{ width: 'auto' }}>
                          {Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="card" style={{ gridColumn: '1 / -1' }}>
          <h3>Gestores e departamentos acompanhados</h3>
          <p className="hint">Marque os departamentos de cada gestor. Gestor sem nenhum departamento marcado acompanha <b>todos</b>.</p>
          {!gestores.length && <div className="empty">Nenhum gestor ainda. Mude o papel de alguém para “Gestor” na lista acima.</div>}
          {gestores.map((u) => {
            const cur = u.manager_departments || []
            const extra = cur.filter((d) => !deptNames.includes(d))
            return (
              <div key={u.id} style={{ padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
                <div style={{ marginBottom: 8 }}><b>{who(u)}</b> <span className="hint">· {cur.length ? cur.length + (cur.length === 1 ? ' departamento' : ' departamentos') : 'todos os departamentos'}</span></div>
                <div className="chips">
                  {[...deptNames, ...extra].map((d) => (
                    <button key={d} type="button" className="chip" aria-pressed={cur.includes(d)} onClick={() => toggleScope(u, d)}>{d}</button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
        <div className="card">
          <h3>Departamentos</h3>
          <form className="bar" onSubmit={addDept}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Novo departamento" />
            <button className="btn">Adicionar</button>
          </form>
          {departments.map((d) => (
            <div className="dep" key={d.id}>
              <span style={{ opacity: d.active ? 1 : 0.5 }}>{d.name}{d.active ? '' : ' (inativo)'}</span>
              <button className="btn ghost" onClick={() => toggleDept(d)}>{d.active ? 'Desativar' : 'Reativar'}</button>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
