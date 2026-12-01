// Relatório em Excel (.xlsx) gerado no navegador, a partir da página Painel.
// Abas: Resumo, Chamados, Departamentos, Categorias, Responsáveis, Semanas, Comentários, Histórico.
// Os totais usam fórmulas sobre a aba Chamados: se o gestor filtrar ou corrigir algo, tudo recalcula.
import { supabase, TICKET_SELECT, PRI, ST, DAY, ms, who } from './lib.js'

export const PERIODS = {
  tudo: 'Todo o histórico',
  mes: 'Este mês',
  mes_passado: 'Mês passado',
  d30: 'Últimos 30 dias',
  d90: 'Últimos 90 dias',
  ano: 'Este ano'
}

function periodRange(p) {
  const now = new Date()
  const y = now.getFullYear(), m = now.getMonth()
  switch (p) {
    case 'mes': return [new Date(y, m, 1).getTime(), Infinity]
    case 'mes_passado': return [new Date(y, m - 1, 1).getTime(), new Date(y, m, 1).getTime()]
    case 'd30': return [Date.now() - 30 * DAY, Infinity]
    case 'd90': return [Date.now() - 90 * DAY, Infinity]
    case 'ano': return [new Date(y, 0, 1).getTime(), Infinity]
    default: return [0, Infinity]
  }
}

// Busca todas as linhas, de 1.000 em 1.000 (limite padrão da API do Supabase)
async function fetchAll(build) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999)
    if (error) throw error
    out.push(...data)
    if (data.length < 1000) return out
  }
}

// O Excel não tem fuso horário: grava a data já no horário de Brasília (do navegador)
const xd = (d) => (d ? new Date(ms(d) - new Date(ms(d)).getTimezoneOffset() * 6e4) : null)
const hours = (a, b) => Math.round(((ms(b) - ms(a)) / 36e5) * 10) / 10

const FONT = { name: 'Arial', size: 10 }
const HEAD = {
  font: { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } },
  fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } },
  alignment: { vertical: 'middle', wrapText: true }
}
const DATE_FMT = 'dd/mm/yyyy hh:mm'

// Cria uma aba com cabeçalho, larguras, filtro e primeira linha congelada
function table(wb, name, cols, rows) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] })
  ws.columns = cols.map((c) => ({ header: c.h, key: c.k, width: c.w || 14, style: { font: FONT, numFmt: c.f } }))
  ws.getRow(1).eachCell((cell) => Object.assign(cell, HEAD))
  ws.getRow(1).height = 30
  rows.forEach((r) => ws.addRow(r))
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } }
  cols.forEach((c, i) => {
    if (c.wrap) ws.getColumn(i + 1).eachCell({ includeEmpty: false }, (cell, n) => { if (n > 1) cell.alignment = { wrapText: true, vertical: 'top' } })
  })
  return ws
}

function eventText(ev, names) {
  if (ev.action === 'created') return 'Abriu o chamado'
  if (ev.action === 'status') return `Status: ${ST[ev.old_value] || ev.old_value || '–'} → ${ST[ev.new_value] || ev.new_value}`
  if (ev.action === 'priority') return `Prioridade: ${PRI[ev.old_value]?.l || ev.old_value || '–'} → ${PRI[ev.new_value]?.l || ev.new_value}`
  if (ev.action === 'assignee') return ev.new_value ? 'Atribuiu a ' + (names[ev.new_value] || 'outra pessoa') : 'Removeu o responsável'
  return ev.action
}

export async function exportReport({ period = 'tudo', me, scope = null, onStep = () => {}, download = true }) {
  onStep('Buscando chamados…')
  const [a, b] = periodRange(period)
  // Gestor (scope): só os departamentos dele ([] = todos), igual à aba Acompanhamento
  const allTickets = (await fetchAll(() => supabase.from('tickets').select(TICKET_SELECT).order('created_at', { ascending: true })))
    .filter((t) => !scope || !scope.length || scope.includes(t.department))
  const tickets = allTickets.filter((t) => ms(t.created_at) >= a && ms(t.created_at) < b)
  const ids = new Set(tickets.map((t) => t.id))

  onStep('Buscando comentários e histórico…')
  const cSel = 'ticket_id, author_id, body, created_at, author:profiles(full_name,email)'
  let comments
  try {
    comments = await fetchAll(() => supabase.from('ticket_comments').select(cSel + ', images').order('created_at'))
  } catch {
    comments = await fetchAll(() => supabase.from('ticket_comments').select(cSel).order('created_at')) // base sem a migração 005
  }
  comments = comments.filter((c) => ids.has(c.ticket_id))
  const events = (await fetchAll(() => supabase.from('ticket_events')
    .select('ticket_id, action, old_value, new_value, created_at, actor:profiles(full_name,email)').order('created_at')))
    .filter((e) => ids.has(e.ticket_id))
  const people = await fetchAll(() => supabase.from('profiles').select('id, full_name, email'))
  const names = Object.fromEntries(people.map((p) => [p.id, who(p)]))

  onStep('Montando a planilha…')
  const { default: ExcelJS } = await import('exceljs') // carregado só quando alguém exporta
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Central de Chamados TI'
  wb.created = new Date()
  wb.calcProperties.fullCalcOnLoad = true
  const ws = wb.addWorksheet('Resumo') // primeira aba; preenchida no fim

  const byTicket = {}
  for (const c of comments) (byTicket[c.ticket_id] ||= []).push(c)
  const code = Object.fromEntries(tickets.map((t) => [t.id, t.code]))
  const base = globalThis.location ? location.origin + location.pathname : ''
  const now = Date.now()

  // ---------- Chamados ----------
  const N = tickets.length + 1 // última linha de dados
  const rows = tickets.map((t, i) => {
    const r = i + 2
    const cs = byTicket[t.id] || []
    const first = cs.find((c) => c.author_id !== t.requester_id)
    const resolved = t.status === 'resolvido' && t.resolved_at
    return {
      code: t.code, title: t.title, desc: t.description, dept: t.department, cat: t.category,
      pri: PRI[t.priority]?.l || t.priority, st: ST[t.status] || t.status, loc: t.location || '',
      req: who(t.requester), reqmail: t.requester?.email || '',
      asg: t.assignee ? who(t.assignee) : 'Sem responsável',
      created: xd(t.created_at), first: first ? xd(first.created_at) : null,
      resolved: resolved ? xd(t.resolved_at) : null, updated: xd(t.updated_at),
      h1: { formula: `IF(M${r}="","",ROUND((M${r}-L${r})*24,1))`, result: first ? hours(t.created_at, first.created_at) : '' },
      hr: { formula: `IF(N${r}="","",ROUND((N${r}-L${r})*24,1))`, result: resolved ? hours(t.created_at, t.resolved_at) : '' },
      age: { formula: `IF(G${r}="Resolvido","",ROUND(NOW()-L${r},1))`, result: resolved ? '' : Math.round(((now - ms(t.created_at)) / DAY) * 10) / 10 },
      ncom: cs.length,
      nimg: cs.reduce((s, c) => s + (c.images?.length || 0), 0),
      link: { text: 'Abrir', hyperlink: `${base}#/chamado/${t.id}` }
    }
  })
  const wsT = table(wb, 'Chamados', [
    { h: 'Código', k: 'code', w: 11 }, { h: 'Título', k: 'title', w: 34, wrap: true }, { h: 'Descrição', k: 'desc', w: 60, wrap: true },
    { h: 'Departamento', k: 'dept', w: 18 }, { h: 'Categoria', k: 'cat', w: 22 }, { h: 'Prioridade', k: 'pri', w: 11 },
    { h: 'Status', k: 'st', w: 22 }, { h: 'Local', k: 'loc', w: 16 }, { h: 'Solicitante', k: 'req', w: 24 },
    { h: 'Email do solicitante', k: 'reqmail', w: 30 }, { h: 'Responsável', k: 'asg', w: 22 },
    { h: 'Aberto em', k: 'created', w: 16, f: DATE_FMT }, { h: '1ª resposta da TI', k: 'first', w: 16, f: DATE_FMT },
    { h: 'Resolvido em', k: 'resolved', w: 16, f: DATE_FMT }, { h: 'Última atualização', k: 'updated', w: 16, f: DATE_FMT },
    { h: 'Horas até 1ª resposta', k: 'h1', w: 12, f: '0.0' }, { h: 'Horas até resolução', k: 'hr', w: 12, f: '0.0' },
    { h: 'Dias em aberto', k: 'age', w: 10, f: '0.0' }, { h: 'Comentários', k: 'ncom', w: 11 },
    { h: 'Imagens nos comentários', k: 'nimg', w: 12 }, { h: 'Link', k: 'link', w: 8 }
  ], rows)
  wsT.getColumn(21).eachCell((c, n) => { if (n > 1) c.font = { ...FONT, color: { argb: 'FF2563EB' }, underline: true } })

  // Intervalos da aba Chamados usados nas fórmulas
  const R = (col) => `Chamados!$${col}$2:$${col}$${Math.max(N, 2)}`
  const ST_R = R('G'), HR_R = R('Q'), OPEN = '"<>Resolvido"', DONE = '"Resolvido"'

  // ---------- Agrupamentos (departamento, categoria, responsável) ----------
  const group = (name, col, keyOf, label) => {
    const counts = {}
    for (const t of tickets) {
      const k = keyOf(t)
      const g = (counts[k] ||= { n: 0, open: 0, done: 0, hot: 0, h: 0 })
      g.n++
      if (t.status === 'resolvido') { g.done++; if (t.resolved_at) g.h += hours(t.created_at, t.resolved_at) }
      else { g.open++; if (['alta', 'urgente'].includes(t.priority)) g.hot++ }
    }
    const keys = Object.keys(counts).sort((x, y) => counts[y].n - counts[x].n || x.localeCompare(y))
    const K = R(col)
    const data = keys.map((k, i) => {
      const r = i + 2, g = counts[k]
      return {
        k,
        n: { formula: `COUNTIF(${K},A${r})`, result: g.n },
        open: { formula: `COUNTIFS(${K},A${r},${ST_R},${OPEN})`, result: g.open },
        done: { formula: `COUNTIFS(${K},A${r},${ST_R},${DONE})`, result: g.done },
        pct: { formula: `IF(B${r}=0,"",D${r}/B${r})`, result: g.n ? g.done / g.n : '' },
        avg: { formula: `IFERROR(ROUND(AVERAGEIFS(${HR_R},${K},A${r},${ST_R},${DONE}),1),"")`, result: g.done ? Math.round((g.h / g.done) * 10) / 10 : '' },
        hot: { formula: `COUNTIFS(${K},A${r},${ST_R},${OPEN},${R('F')},"Alta")+COUNTIFS(${K},A${r},${ST_R},${OPEN},${R('F')},"Urgente")`, result: g.hot }
      }
    })
    const ws = table(wb, name, [
      { h: label, k: 'k', w: 28 }, { h: 'Total', k: 'n', w: 10 }, { h: 'Em aberto', k: 'open', w: 11 },
      { h: 'Resolvidos', k: 'done', w: 11 }, { h: '% resolvidos', k: 'pct', w: 12, f: '0%' },
      { h: 'Tempo médio de resolução (h)', k: 'avg', w: 16, f: '0.0' }, { h: 'Alta/urgente em aberto', k: 'hot', w: 14 }
    ], data)
    const last = data.length + 1, tr = last + 1
    const tot = ws.addRow({
      k: 'Total',
      n: { formula: `SUM(B2:B${last})`, result: tickets.length },
      open: { formula: `SUM(C2:C${last})` }, done: { formula: `SUM(D2:D${last})` },
      pct: { formula: `IF(B${tr}=0,"",D${tr}/B${tr})` },
      avg: { formula: `IFERROR(ROUND(AVERAGEIF(${ST_R},${DONE},${HR_R}),1),"")` },
      hot: { formula: `SUM(G2:G${last})` }
    })
    tot.font = { ...FONT, bold: true }
    tot.eachCell((c) => { c.border = { top: { style: 'thin' } } })
  }
  group('Departamentos', 'D', (t) => t.department, 'Departamento')
  group('Categorias', 'E', (t) => t.category, 'Categoria')
  group('Responsáveis', 'K', (t) => (t.assignee ? who(t.assignee) : 'Sem responsável'), 'Responsável')

  // ---------- Semanas (segunda a domingo) ----------
  const monday = (x) => { const d = new Date(x); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime() }
  const oldest = tickets.reduce((m, t) => Math.min(m, ms(t.created_at)), now)
  const firstWeek = monday(a > 0 ? a : oldest)
  const weeks = []
  for (let w = firstWeek; w <= Math.min(now, b - 1); w += 7 * DAY) weeks.push(monday(w + DAY)) // +1 dia evita erro no horário de verão
  table(wb, 'Semanas', [
    { h: 'Semana (segunda-feira)', k: 'w', w: 16, f: 'dd/mm/yyyy' }, { h: 'Abertos', k: 'c', w: 10 }, { h: 'Resolvidos', k: 'r', w: 11 }
  ], weeks.map((w, i) => {
    const r = i + 2, e = w + 7 * DAY
    return {
      w: xd(w),
      c: { formula: `COUNTIFS(${R('L')},">="&A${r},${R('L')},"<"&A${r}+7)`, result: tickets.filter((t) => ms(t.created_at) >= w && ms(t.created_at) < e).length },
      r: { formula: `COUNTIFS(${R('N')},">="&A${r},${R('N')},"<"&A${r}+7)`, result: tickets.filter((t) => t.status === 'resolvido' && ms(t.resolved_at) >= w && ms(t.resolved_at) < e).length }
    }
  }))

  // ---------- Comentários e Histórico ----------
  const req = Object.fromEntries(tickets.map((t) => [t.id, t.requester_id]))
  table(wb, 'Comentários', [
    { h: 'Chamado', k: 'c', w: 11 }, { h: 'Data', k: 'd', w: 16, f: DATE_FMT }, { h: 'Autor', k: 'a', w: 24 },
    { h: 'Quem', k: 'q', w: 12 }, { h: 'Comentário', k: 'b', w: 80, wrap: true }, { h: 'Imagens', k: 'i', w: 9 }
  ], comments.map((c) => ({
    c: code[c.ticket_id], d: xd(c.created_at), a: who(c.author),
    q: c.author_id === req[c.ticket_id] ? 'Solicitante' : 'TI', b: c.body, i: c.images?.length || 0
  })))
  table(wb, 'Histórico', [
    { h: 'Chamado', k: 'c', w: 11 }, { h: 'Data', k: 'd', w: 16, f: DATE_FMT }, { h: 'Quem', k: 'a', w: 24 }, { h: 'O que aconteceu', k: 'e', w: 60 }
  ], events.map((e) => ({ c: code[e.ticket_id], d: xd(e.created_at), a: who(e.actor), e: eventText(e, names) })))

  // ---------- Resumo (primeira aba) ----------
  ws.columns = [{ width: 44 }, { width: 22 }]
  const put = (label, value, f) => {
    const row = ws.addRow([label, value])
    row.font = FONT
    if (f) row.getCell(2).numFmt = f
    row.getCell(2).alignment = { horizontal: 'right' }
    return row
  }
  const title = (txt) => { ws.addRow([]); const r = ws.addRow([txt]); r.font = { ...FONT, bold: true, size: 12 } }
  const h = ws.addRow(['Relatório da Central de Chamados de TI'])
  h.font = { ...FONT, bold: true, size: 14 }
  put('Período (chamados abertos em)', PERIODS[period])
  put('Gerado em', xd(new Date().toISOString()), DATE_FMT)
  put('Gerado por', who(me))
  if (scope) put('Departamentos', scope.length ? scope.join(', ') : 'Todos')

  const resolvedTickets = tickets.filter((t) => t.status === 'resolvido' && t.resolved_at)
  const avgH = resolvedTickets.length ? Math.round((resolvedTickets.reduce((s, t) => s + hours(t.created_at, t.resolved_at), 0) / resolvedTickets.length) * 10) / 10 : ''
  const answered = rows.filter((r) => r.h1.result !== '')
  const avgFirst = answered.length ? Math.round((answered.reduce((s, r) => s + r.h1.result, 0) / answered.length) * 10) / 10 : ''
  title('No período')
  const p0 = ws.rowCount + 1
  put('Chamados abertos', { formula: `COUNTA(${R('A')})`, result: tickets.length })
  put('Resolvidos', { formula: `COUNTIF(${ST_R},${DONE})`, result: resolvedTickets.length })
  put('Ainda em aberto', { formula: `COUNTIF(${ST_R},${OPEN})-COUNTBLANK(${ST_R})`, result: tickets.length - resolvedTickets.length })
  put('% resolvidos', { formula: `IF(B${p0}=0,"",B${p0 + 1}/B${p0})`, result: tickets.length ? resolvedTickets.length / tickets.length : '' }, '0%')
  put('Tempo médio até a 1ª resposta da TI (horas)', { formula: `IFERROR(ROUND(AVERAGE(${R('P')}),1),"")`, result: avgFirst }, '0.0')
  put('Tempo médio de resolução (horas)', { formula: `IFERROR(ROUND(AVERAGEIF(${ST_R},${DONE},${HR_R}),1),"")`, result: avgH }, '0.0')
  put('Urgentes no período', { formula: `COUNTIF(${R('F')},"Urgente")`, result: tickets.filter((t) => t.priority === 'urgente').length })

  // Foto da situação atual, igual aos números do Painel (considera todos os chamados)
  const open = allTickets.filter((t) => t.status !== 'resolvido')
  const res30 = allTickets.filter((t) => t.resolved_at && t.status === 'resolvido' && now - ms(t.resolved_at) < 30 * DAY)
  title(scope ? 'Situação atual (todos os chamados desses departamentos)' : 'Situação atual (igual ao Painel, todos os chamados)')
  put('Em aberto', open.length)
  put('Urgentes em aberto', open.filter((t) => t.priority === 'urgente').length)
  put('Sem responsável', open.filter((t) => !t.assignee_id).length)
  put('Abertos há mais de 3 dias', open.filter((t) => now - ms(t.created_at) > 3 * DAY).length)
  put('Resolvidos nos últimos 30 dias', res30.length)
  put('Tempo médio de resolução, últimos 30 dias (horas)',
    res30.length ? Math.round((res30.reduce((s, t) => s + hours(t.created_at, t.resolved_at), 0) / res30.length) * 10) / 10 : '', '0.0')

  title('Abas deste arquivo')
  ;[
    ['Chamados', 'Um chamado por linha, com todos os dados e tempos'],
    ['Departamentos / Categorias / Responsáveis', 'Totais, em aberto, resolvidos e tempo médio'],
    ['Semanas', 'Chamados abertos e resolvidos por semana'],
    ['Comentários', 'Todas as mensagens trocadas nos chamados'],
    ['Histórico', 'Mudanças de status, prioridade e responsável']
  ].forEach(([a, b2]) => { const r = ws.addRow([a, b2]); r.font = FONT })
  ws.getColumn(2).width = 48

  onStep('Baixando…')
  const buf = await wb.xlsx.writeBuffer()
  if (!download) return buf // usado nos testes
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  const stamp = new Date().toLocaleDateString('pt-BR').split('/').reverse().join('-')
  link.href = url
  link.download = `relatorio-chamados-${scope?.length === 1 ? scope[0].toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-') + '-' : ''}${period}-${stamp}.xlsx`
  document.body.appendChild(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return tickets.length
}
