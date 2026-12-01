import { useState } from 'react'
import { PERIODS, exportReport } from '../report.js'

// Quadro de exportação do relatório em Excel (Painel da TI e Acompanhamento do gestor)
// scope: departamentos do gestor ([] = todos); null = admin, todos os chamados
export default function ExportBox({ me, scope = null }) {
  const [period, setPeriod] = useState('tudo')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const run = async () => {
    setMsg(''); setBusy('Preparando…')
    try {
      const n = await exportReport({ period, me, scope, onStep: setBusy })
      setMsg(n ? `Relatório baixado com ${n} ${n === 1 ? 'chamado' : 'chamados'}.` : 'Relatório baixado. Não há chamados abertos nesse período.')
    } catch (e) {
      setMsg('Não foi possível gerar o relatório: ' + (e.message || e))
    }
    setBusy('')
  }
  return (
    <div className="card" style={{ marginBottom: 24 }}>
      <h3>Relatório em Excel</h3>
      <p className="hint" style={{ marginTop: 0 }}>
        {scope
          ? <>Planilha com os chamados {scope.length ? <>de <b>{scope.join(', ')}</b></> : <>de <b>todos os departamentos</b></>}: resumo, cada chamado com tempos de resposta e resolução, totais por departamento, categoria, responsável e semana, comentários e histórico.</>
          : 'Planilha completa para enviar ao gestor: resumo, todos os chamados com tempos de resposta e resolução, totais por departamento, categoria, responsável e semana, comentários e histórico.'}
      </p>
      <div className="bar" style={{ marginBottom: 0 }}>
        <select value={period} onChange={(e) => setPeriod(e.target.value)} disabled={!!busy} aria-label="Período do relatório">
          {Object.entries(PERIODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="btn" onClick={run} disabled={!!busy}>{busy || 'Exportar para Excel'}</button>
        {msg && <span className="hint" role="status">{msg}</span>}
      </div>
    </div>
  )
}
