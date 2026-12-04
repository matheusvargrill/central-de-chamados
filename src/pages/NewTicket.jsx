import { useState } from 'react'
import { supabase, CATS, PRI, UNITS, notify, markSeen, pickImages, uploadImages } from '../lib.js'
import ImagePicker from './ImagePicker.jsx'

export default function NewTicket({ profile, departments, onCreated }) {
  const empty = { title: '', description: '', department: profile.department || '', location: '', category: '', priority: 'media' }
  const [f, setF] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(null)
  const [err, setErr] = useState('')
  const [files, setFiles] = useState([])
  const [imgErr, setImgErr] = useState('')
  const addFiles = (list) => {
    const { ok, bad } = pickImages(Array.from(list || []), files.length)
    setImgErr(bad.join(' · '))
    if (ok.length) setFiles((cur) => [...cur, ...ok])
  }
  // Colar um print (Ctrl+V) direto no campo de descrição
  const onPaste = (e) => {
    const imgs = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'))
    if (imgs.length) { e.preventDefault(); addFiles(imgs) }
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const depts = departments.filter((d) => d.active).map((d) => d.name)
  if (f.department && !depts.includes(f.department)) depts.push(f.department)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    const { data, error } = await supabase.from('tickets')
      .insert({ ...f, title: f.title.trim(), description: f.description.trim(), location: f.location.trim() || null, requester_id: profile.id })
      .select('id, code').single()
    if (error) { setBusy(false); setErr('Não foi possível abrir o chamado: ' + error.message); return }
    const { failed } = files.length ? await uploadImages(data.id, files) : { failed: 0 }
    setBusy(false)
    if (failed) setErr(`O chamado ${data.code} foi aberto, mas ${failed === 1 ? '1 imagem não foi enviada' : failed + ' imagens não foram enviadas'}. Abra o chamado em “Meus chamados” para conferir.`)
    markSeen(data.id)
    setDone(data)
    setF({ ...empty, department: f.department })
    setFiles([]); setImgErr('')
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
        <label>Unidade / local
          <select value={f.location} onChange={set('location')} required>
    <option value="">Selecione…</option>
    {UNITS.map((u) => <option key={u}>{u}</option>)}
  </select>
        </label>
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
      <label>Descrição<textarea value={f.description} onChange={set('description')} maxLength={5000} required onPaste={onPaste} placeholder="O que aconteceu, desde quando, mensagens de erro, equipamento afetado…" /></label>
      <ImagePicker files={files} onAdd={addFiles} onRemove={(i) => setFiles(files.filter((_, j) => j !== i))} err={imgErr} disabled={busy} />
      <p className="hint" style={{ margin: 0 }}>Nunca escreva senhas no chamado.</p>
      {err && <div className="note">{err}</div>}
      <div className="btns"><button className="btn red" disabled={busy}>{busy ? (files.length ? 'Enviando imagens…' : 'Enviando…') : 'Abrir chamado'}</button></div>
      {done && <div className="ok">Chamado <b>{done.code}</b> aberto. Acompanhe em <a href="#/meus">Meus chamados</a>.</div>}
    </form>
  )
}
