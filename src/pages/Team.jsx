import { useEffect, useState } from 'react'
import { supabase, who } from '../lib.js'

export default function Team({ me, departments, reloadDepartments }) {
  const [users, setUsers] = useState([])
  const [q, setQ] = useState('')
  const [name, setName] = useState('')
  const [msg, setMsg] = useState('')

  const load = () => supabase.from('profiles').select('*').order('full_name').then(({ data }) => setUsers(data || []))
  useEffect(() => { load() }, [])

  const setRole = async (u, role) => {
    const { error } = await supabase.from('profiles').update({ role }).eq('id', u.id)
    setMsg(error ? 'Erro: ' + error.message : `${who(u)} agora é ${role === 'admin' ? 'administrador' : 'colaborador'}.`)
    load()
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
  const list = users.filter((u) => !s || [u.full_name, u.email, u.department].join(' ').toLowerCase().includes(s))

  return (
    <section>
      <h2 className="sec">Equipe e departamentos</h2>
      {msg && <div className="note">{msg}</div>}
      <div className="grid2">
        <div className="card" style={{ gridColumn: '1 / -1' }}>
          <h3>Pessoas</h3>
          <p className="hint">Todo colaborador aparece aqui depois de entrar pela primeira vez com o email corporativo (@varandagrill.com.br ou @intermezzogourmet.com.br). Administradores veem e atendem todos os chamados.</p>
          <div className="bar"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar pessoa…" /></div>
          <div className="scroll">
            <table className="users stack">
              <thead><tr><th>Nome</th><th>Email</th><th>Departamento</th><th>Papel</th><th></th></tr></thead>
              <tbody>
                {list.map((u) => (
                  <tr key={u.id}>
                    <td data-l="Nome">{who(u)}</td>
                    <td data-l="Email">{u.email}</td>
                    <td data-l="Departamento">{u.department || '–'}</td>
                    <td data-l="Papel">{u.role === 'admin' ? 'Administrador' : 'Colaborador'}</td>
                    <td data-l="">
                      {u.id === me.id ? <span className="hint">Você</span>
                        : u.role === 'admin'
                          ? <button className="btn ghost" onClick={() => setRole(u, 'user')}>Remover admin</button>
                          : <button className="btn ghost" onClick={() => setRole(u, 'admin')}>Tornar admin</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
