import { DAY, ms, dur, who, isOpen } from '../lib.js'
import ExportBox from './ExportBox.jsx'

function count(list, f) {
  const m = {}
  for (const t of list) { const k = f(t); m[k] = (m[k] || 0) + 1 }
  return Object.entries(m).sort((a, b) => b[1] - a[1])
}
function Bars({ pairs }) {
  if (!pairs.length) return <p className="hint">Sem dados ainda.</p>
  const max = Math.max(1, ...pairs.map((p) => p[1]))
  return pairs.map(([l, n]) => (
    <div className="hb" key={l}>
      <span className="lb" title={l}>{l}</span>
      <span className="tr"><span className="fl" style={{ display: 'block', width: (n / max * 100).toFixed(1) + '%' }} /></span>
      <span className="nv">{n}</span>
    </div>
  ))
}

export default function Dashboard({ tickets: all, me }) {
  const now = Date.now()
  const open = all.filter(isOpen)
  const res30 = all.filter((t) => t.resolved_at && now - ms(t.resolved_at) < 30 * DAY)
  const avg = res30.length ? res30.reduce((s, t) => s + ms(t.resolved_at) - ms(t.created_at), 0) / res30.length : 0
  const kpis = [
    [open.length, 'Em aberto'],
    [open.filter((t) => t.priority === 'urgente').length, 'Urgentes em aberto', open.some((t) => t.priority === 'urgente')],
    [open.filter((t) => !t.assignee_id).length, 'Sem responsável'],
    [open.filter((t) => now - ms(t.created_at) > 3 * DAY).length, 'Abertos há mais de 3 dias'],
    [res30.length, 'Resolvidos em 30 dias'],
    [res30.length ? dur(avg) : '–', 'Tempo médio de resolução (30 dias)']
  ]
  const start = new Date(); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  const weeks = []
  for (let i = 7; i >= 0; i--) {
    const a = start.getTime() - i * 7 * DAY, b = a + 7 * DAY
    weeks.push({
      d: new Date(a).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
      c: all.filter((t) => ms(t.created_at) >= a && ms(t.created_at) < b).length,
      r: all.filter((t) => t.resolved_at && ms(t.resolved_at) >= a && ms(t.resolved_at) < b).length
    })
  }
  const wm = Math.max(1, ...weeks.map((w) => Math.max(w.c, w.r)))
  const byTech = {}
  for (const t of res30) {
    const k = t.assignee ? who(t.assignee) : 'Sem responsável'
    const a = byTech[k] || (byTech[k] = { n: 0, s: 0 }); a.n++; a.s += ms(t.resolved_at) - ms(t.created_at)
  }
  return (
    <section>
      <h2 className="sec">Painel da TI</h2>
      <ExportBox me={me} />
      <div className="kpis">
        {kpis.map(([v, l, hot]) => <div key={l} className={'kpi' + (hot ? ' hot' : '')}><div className="v">{v}</div><div className="k">{l}</div></div>)}
      </div>
      <div className="grid2">
        <div className="card"><h3>Abertos × resolvidos por semana</h3>
          <div className="weeks">
            {weeks.map((w) => (
              <div className="wk" key={w.d}>
                <div className="bars">
                  <div className="b1" style={{ height: (w.c / wm * 100) + '%' }} title={'Abertos: ' + w.c} />
                  <div className="b2" style={{ height: (w.r / wm * 100) + '%' }} title={'Resolvidos: ' + w.r} />
                </div>
                <span className="d">{w.d}</span>
              </div>
            ))}
          </div>
          <div className="legend"><span><i style={{ background: 'var(--ink)' }} />Abertos</span><span><i style={{ background: 'var(--green)' }} />Resolvidos</span></div>
        </div>
        <div className="card"><h3>Em aberto por departamento</h3><Bars pairs={count(open, (t) => t.department)} /></div>
        <div className="card"><h3>Em aberto por categoria</h3><Bars pairs={count(open, (t) => t.category)} /></div>
        <div className="card"><h3>Em aberto por responsável</h3><Bars pairs={count(open, (t) => t.assignee ? who(t.assignee) : 'Sem responsável')} /></div>
        <div className="card"><h3>Todos os chamados por departamento</h3><Bars pairs={count(all, (t) => t.department)} /></div>
        <div className="card"><h3>Resolvidos em 30 dias por técnico</h3>
          {Object.keys(byTech).length ? Object.entries(byTech).map(([k, a]) => (
            <div className="hb" key={k}><span className="lb">{k}</span><span>{a.n} resolvidos</span><span className="nv" style={{ whiteSpace: 'nowrap' }}>{dur(a.s / a.n)}</span></div>
          )) : <p className="hint">Sem chamados resolvidos nos últimos 30 dias.</p>}
        </div>
      </div>
    </section>
  )
}
