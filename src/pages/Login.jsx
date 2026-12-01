import { useState } from 'react'
import { supabase, DOMAINS } from '../lib.js'

export default function Login({ error, loading }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const signIn = async () => {
    setBusy(true); setErr('')
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'azure',
      options: { scopes: 'email openid profile', redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } }
    })
    if (error) { setErr(error.message); setBusy(false) }
  }
  return (
    <div className="login">
      <div className="box">
        <div className="brand" style={{ color: '#9ba5ae' }}><b style={{ color: 'var(--red)' }}>■</b> TI · Grupo Varanda</div>
        <h1>Central de chamados</h1>
        <p>Entre com seu email corporativo <b>{DOMAINS[0]}</b> ou <b>{DOMAINS[1]}</b> para abrir e acompanhar chamados de TI.</p>
        {(error || err) && <div className="err">{error || err}</div>}
        <button className="msbtn" onClick={signIn} disabled={busy || loading}>
          <svg viewBox="0 0 21 21" aria-hidden="true"><path fill="#f25022" d="M1 1h9v9H1z"/><path fill="#7fba00" d="M11 1h9v9h-9z"/><path fill="#00a4ef" d="M1 11h9v9H1z"/><path fill="#ffb900" d="M11 11h9v9h-9z"/></svg>
          {loading ? 'Carregando…' : busy ? 'Abrindo Microsoft…' : 'Entrar com Microsoft'}
        </button>
        <p style={{ fontSize: 14 }}>Problemas para entrar? Fale com a equipe de TI.</p>
      </div>
    </div>
  )
}
