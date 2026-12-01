import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, TICKET_SELECT, PRI, ST, fmt, dur, who, ms, notify, markSeen, listImages, pickImages, uploadImages, signImages } from '../lib.js'
import ImagePicker from './ImagePicker.jsx'

export default function TicketDrawer({ id, profile, admin, onClose, onChanged, toast }) {
  const [t, setT] = useState(null)
  const [missing, setMissing] = useState(false)
  const [comments, setComments] = useState([])
  const [events, setEvents] = useState([])
  const [admins, setAdmins] = useState([])
  const [images, setImages] = useState([])
  const [commentUrls, setCommentUrls] = useState({})
  const [files, setFiles] = useState([])
  const [imgErr, setImgErr] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const closeRef = useRef(null)

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from('tickets').select(TICKET_SELECT).eq('id', id).maybeSingle(),
      supabase.from('ticket_comments').select('*, author:profiles(id,full_name,email)').eq('ticket_id', id).order('created_at'),
      supabase.from('ticket_events').select('*, actor:profiles(id,full_name,email)').eq('ticket_id', id).order('created_at')
    ])
    if (!a.data) { setMissing(true); return }
    setT(a.data); setComments(b.data || []); setEvents(c.data || [])
    signImages((b.data || []).flatMap((x) => x.images || [])).then(setCommentUrls)
    markSeen(id)
  }, [id])

  useEffect(() => {
    load()
    closeRef.current?.focus()
    const ch = supabase.channel('ticket-' + id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ticket_comments', filter: 'ticket_id=eq.' + id }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tickets', filter: 'id=eq.' + id }, load)
      .subscribe()
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => { supabase.removeChannel(ch); window.removeEventListener('keydown', esc) }
  }, [id, load, onClose])

  useEffect(() => { listImages(id).then(setImages) }, [id])

  useEffect(() => {
    if (admin) supabase.from('profiles').select('id,full_name,email').eq('role', 'admin').order('full_name').then(({ data }) => setAdmins(data || []))
  }, [admin])

  const update = async (patch) => {
    const { error } = await supabase.from('tickets').update(patch).eq('id', id)
    if (error) { toast('Não foi possível atualizar: ' + error.message); return false }
    await load(); onChanged()
    if (t.requester_id !== profile.id) notify('updated', id).then((ok) => !ok && toast('Chamado atualizado, mas o email de aviso não foi enviado.'))
    return true
  }

  const addFiles = (list) => {
    const { ok, bad } = pickImages(Array.from(list || []), files.length)
    setImgErr(bad.join(' · '))
    if (ok.length) setFiles((cur) => [...cur, ...ok])
  }
  const onPaste = (e) => {
    const imgs = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'))
    if (imgs.length) { e.preventDefault(); addFiles(imgs) }
  }

  const send = async (e) => {
    e.preventDefault()
    if (!text.trim() && !files.length) return
    setBusy(true)
    // envia as imagens primeiro: o comentário só aparece para os outros quando elas já estão prontas
    const { paths, failed } = files.length ? await uploadImages(id, files, 'c/') : { paths: [], failed: 0 }
    if (failed && !paths.length && !text.trim()) { toast('Não foi possível enviar as imagens. Tente de novo.'); setBusy(false); return }
    const body = text.trim() || (paths.length === 1 ? 'Imagem anexada.' : 'Imagens anexadas.')
    const { error } = await supabase.from('ticket_comments').insert({ ticket_id: id, author_id: profile.id, body, images: paths })
    if (error) { toast('Não foi possível enviar: ' + error.message); setBusy(false); return }
    if (failed) toast(failed === 1 ? 'Comentário enviado, mas 1 imagem não foi anexada.' : `Comentário enviado, mas ${failed} imagens não foram anexadas.`)
    setText(''); setFiles([]); setImgErr('')
    if (admin && t.requester_id !== profile.id && t.status === 'aberto') {
      await supabase.from('tickets').update({ status: 'andamento', ...(t.assignee_id ? {} : { assignee_id: profile.id }) }).eq('id', id)
    }
    await load(); onChanged(); setBusy(false)
    notify('comment', id).then((ok) => !ok && toast('Comentário salvo, mas o email de aviso não foi enviado.'))
  }

  const nameOf = (uid) => who(admins.find((a) => a.id === uid)) !== '—' ? who(admins.find((a) => a.id === uid)) : uid === t?.assignee_id ? who(t.assignee) : 'outra pessoa'
  const eventText = (ev) => {
    if (ev.action === 'created') return 'abriu o chamado'
    if (ev.action === 'status') return 'mudou o status para ' + (ST[ev.new_value] || ev.new_value)
    if (ev.action === 'priority') return 'mudou a prioridade para ' + (PRI[ev.new_value]?.l || ev.new_value)
    if (ev.action === 'assignee') return ev.new_value ? 'atribuiu o chamado a ' + nameOf(ev.new_value) : 'removeu o responsável'
    return ev.action
  }

  const timeline = [
    ...events.map((e) => ({ k: 'e' + e.id, at: e.created_at, by: e.actor, text: eventText(e) })),
    ...comments.map((c) => ({ k: 'c' + c.id, at: c.created_at, by: c.author, body: c.body, images: c.images || [], it: t && c.author_id !== t.requester_id }))
  ].sort((a, b) => ms(a.at) - ms(b.at))

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="dw-t">
        <div className="dw-h">
          <div><div className="code">{t?.code || ''}</div><h2 id="dw-t">{missing ? 'Chamado não encontrado' : t?.title || 'Carregando…'}</h2></div>
          <button ref={closeRef} className="x" type="button" aria-label="Fechar" onClick={onClose}>×</button>
        </div>
        {t && (
          <div className="dw-b">
            {admin && (
              <div className="adm">
                <label>Status
                  <select value={t.status} onChange={(e) => update({ status: e.target.value })}>
                    {Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label>Responsável
                  <select value={t.assignee_id || ''} onChange={(e) => update({ assignee_id: e.target.value || null })}>
                    <option value="">Sem responsável</option>
                    {admins.map((a) => <option key={a.id} value={a.id}>{who(a)}</option>)}
                  </select>
                </label>
                <label>Prioridade
                  <select value={t.priority} onChange={(e) => update({ priority: e.target.value })}>
                    {Object.entries(PRI).map(([k, v]) => <option key={k} value={k}>{v.l}</option>)}
                  </select>
                </label>
                {t.assignee_id !== profile.id && (
                  <button className="btn red" type="button" onClick={() => update({ assignee_id: profile.id, ...(t.status === 'aberto' ? { status: 'andamento' } : {}) })}>Assumir chamado</button>
                )}
              </div>
            )}
            <dl className="meta">
              <div><dt>Status</dt><dd><span className={'pill s-' + t.status}>{ST[t.status]}</span></dd></div>
              <div><dt>Prioridade</dt><dd><span className={'pill p-' + t.priority}>{PRI[t.priority]?.l}</span></dd></div>
              <div><dt>Solicitante</dt><dd>{who(t.requester)}<br /><span className="hint">{t.requester?.email}</span></dd></div>
              <div><dt>Departamento</dt><dd>{t.department}</dd></div>
              <div><dt>Unidade / local</dt><dd>{t.location || '–'}</dd></div>
              <div><dt>Categoria</dt><dd>{t.category}</dd></div>
              <div><dt>Responsável</dt><dd>{t.assignee ? who(t.assignee) : 'Ainda não atribuído'}</dd></div>
              <div><dt>Aberto em</dt><dd>{fmt(t.created_at)}</dd></div>
              {t.resolved_at && <div><dt>Resolvido em</dt><dd>{fmt(t.resolved_at)}<br /><span className="hint">em {dur(ms(t.resolved_at) - ms(t.created_at))}</span></dd></div>}
            </dl>
            <div>
              <h3 style={{ fontSize: 17, marginBottom: 8 }}>Descrição</h3>
              <div className="desc">{t.description}</div>
              {!!images.length && (
                <div className="thumbs" style={{ marginTop: 10 }}>
                  {images.map((im, i) => (
                    <a key={im.path} className="thumb" href={im.url} target="_blank" rel="noreferrer" title="Abrir imagem em tamanho real">
                      <img src={im.url} alt={'Imagem ' + (i + 1) + ' do chamado'} loading="lazy" />
                    </a>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h3 style={{ fontSize: 17, marginBottom: 12 }}>Histórico</h3>
              <div className="tl">
                {timeline.map((x) => x.body !== undefined ? (
                  <div key={x.k} className={'ev c' + (x.it ? ' fromit' : '')}>
                    <div className="w">{fmt(x.at)} · <b>{who(x.by)}</b>{x.it ? ' (TI)' : ''} comentou</div>
                    <div className="txt">{x.body}</div>
                    {!!x.images.length && (
                      <div className="thumbs" style={{ marginTop: 6 }}>
                        {x.images.map((p, i) => commentUrls[p] ? (
                          <a key={p} className="thumb" href={commentUrls[p]} target="_blank" rel="noreferrer" title="Abrir imagem em tamanho real">
                            <img src={commentUrls[p]} alt={'Imagem ' + (i + 1) + ' do comentário'} loading="lazy" />
                          </a>
                        ) : <div key={p} className="thumb" />)}
                      </div>
                    )}
                  </div>
                ) : (
                  <div key={x.k} className="ev"><div className="w">{fmt(x.at)} · <b>{who(x.by)}</b> {x.text}</div></div>
                ))}
              </div>
            </div>
            {!admin && t.requester_id !== profile.id ? (
              <p className="hint">Visualização de gestor: somente leitura. Comentários e alterações ficam com a TI e com o solicitante.</p>
            ) : (
            <form onSubmit={send} style={{ display: 'grid', gap: 10 }}>
              <label>Adicionar comentário
                <textarea value={text} onChange={(e) => setText(e.target.value)} onPaste={onPaste} maxLength={4000} style={{ minHeight: 90 }}
                  placeholder={admin && t.requester_id !== profile.id ? 'Resposta para o solicitante (ele recebe por email)…' : 'Mais informações para a TI…'} />
              </label>
              <ImagePicker files={files} onAdd={addFiles} onRemove={(i) => setFiles(files.filter((_, j) => j !== i))} err={imgErr} disabled={busy} where="no campo de comentário" />
              <div className="btns"><button className="btn" disabled={busy || (!text.trim() && !files.length)}>{busy ? (files.length ? 'Enviando imagens…' : 'Enviando…') : 'Enviar comentário'}</button></div>
            </form>
            )}
          </div>
        )}
      </aside>
    </>
  )
}
