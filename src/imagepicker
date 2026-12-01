import { useEffect, useRef, useState } from 'react'
import { IMG_MAX_COUNT, IMG_MAX_MB } from '../lib.js'

// Escolha de imagens: botão, arrastar e soltar, ou colar (Ctrl+V) no campo de descrição
export default function ImagePicker({ files, onAdd, onRemove, err, disabled, where = 'no campo de descrição' }) {
  const input = useRef(null)
  const [over, setOver] = useState(false)
  const [previews, setPreviews] = useState([])

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f))
    setPreviews(urls)
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [files])

  return (
    <div
      className={'drop' + (over ? ' over' : '')}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onAdd(e.dataTransfer.files) }}
    >
      <div className="drop-h">
        <span>Imagens <span className="hint">(opcional · até {IMG_MAX_COUNT}, {IMG_MAX_MB} MB cada)</span></span>
        <button type="button" className="btn ghost" disabled={disabled || files.length >= IMG_MAX_COUNT} onClick={() => input.current?.click()}>Adicionar imagens</button>
      </div>
      <p className="hint" style={{ margin: 0 }}>Arraste imagens para cá ou cole um print (Ctrl+V) {where}.</p>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden
        onChange={(e) => { onAdd(e.target.files); e.target.value = '' }} />
      {err && <div className="hint" style={{ color: 'var(--red)' }}>{err}</div>}
      {!!files.length && (
        <div className="thumbs">
          {previews.map((u, i) => (
            <div className="thumb" key={u}>
              <img src={u} alt={'Imagem ' + (i + 1)} />
              <button type="button" aria-label={'Remover imagem ' + (i + 1)} disabled={disabled}
                onClick={() => onRemove(i)}>×</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
