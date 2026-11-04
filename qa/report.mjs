import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { API_URL, APP_URL, CONFIGURED_ROLES, EDIL_ADMIN, QA_DIR, WRITE_PROBES } from './lib/env.mjs'

// Arma report/index.html con lo que dejaron las pruebas: totales por tipo,
// lo que falló (con su mensaje) y la cobertura del checklist — qué puntos
// quedaron revisados por una prueba automática y cuáles siguen siendo manuales.

const REPORT = join(QA_DIR, 'report')
const checklist = JSON.parse(readFileSync(join(QA_DIR, 'checklist.json'), 'utf8'))
const ITEM_IDS = new Set(checklist.flatMap((s) => s.items.map((i) => i.id)))

const readJson = (f) => (existsSync(join(REPORT, f)) ? JSON.parse(readFileSync(join(REPORT, f), 'utf8')) : null)
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const strip = (t) => String(t ?? '').replace(/\u001b\[[0-9;]*m/g, '')

// Cada prueba: { suite, name, status: 'pass'|'fail'|'skip', message, ms }
const tests = []

function fromVitest(file, suite) {
  const data = readJson(file)
  if (!data) return false
  for (const f of data.testResults ?? []) {
    const rel = f.name.split(/frontend-eve\/|backend-eve\//).pop()
    for (const a of f.assertionResults ?? []) {
      tests.push({
        suite,
        file: rel,
        name: [...(a.ancestorTitles ?? []), a.title].join(' › '),
        status: a.status === 'passed' ? 'pass' : a.status === 'failed' ? 'fail' : 'skip',
        message: strip((a.failureMessages ?? []).join('\n')).slice(0, 1200),
        ms: a.duration ?? 0,
      })
    }
  }
  return true
}

function fromJunit(file, suite) {
  if (!existsSync(join(REPORT, file))) return false
  const xml = readFileSync(join(REPORT, file), 'utf8')
  const re = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g
  const attr = (s, n) =>
    (new RegExp(`${n}="([^"]*)"`).exec(s)?.[1] ?? '')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#10;/g, '\n')
  let m
  while ((m = re.exec(xml))) {
    const body = m[3] ?? ''
    const failure = /<failure\b([^>]*)>([\s\S]*?)<\/failure>|<failure\b([^>]*)\/>/.exec(body)
    tests.push({
      suite,
      file: attr(m[1], 'file').split('/qa/').pop(),
      name: attr(m[1], 'name'),
      status: failure ? 'fail' : /<skipped/.test(body) ? 'skip' : 'pass',
      message: failure ? strip(attr(failure[1] ?? failure[3] ?? '', 'message') || failure[2] || '').slice(0, 1200) : '',
      ms: Number(attr(m[1], 'time')) * 1000,
    })
  }
  return true
}

function fromPlaywright(file, suite) {
  const data = readJson(file)
  if (!data) return false
  const walk = (s, path) => {
    for (const spec of s.specs ?? []) {
      for (const t of spec.tests ?? []) {
        const last = t.results?.[t.results.length - 1]
        tests.push({
          suite,
          file: spec.file,
          name: [...path, spec.title].join(' › ') + ` (${t.projectName})`,
          status: t.status === 'skipped' ? 'skip' : last?.status === 'passed' ? 'pass' : 'fail',
          message: strip((last?.errors ?? []).map((e) => e.message).join('\n')).slice(0, 1200),
          notes: (t.annotations ?? []).map((a) => `${a.type}: ${a.description}`),
          ms: last?.duration ?? 0,
        })
      }
    }
    for (const child of s.suites ?? []) walk(child, child.title && !child.title.endsWith('.mjs') ? [...path, child.title] : path)
  }
  for (const s of data.suites ?? []) walk(s, [])
  return true
}

// `node report.mjs escribe`: el de la QA que escribe (copia local), en report/escribe.html
const WRITING = process.argv[2] === 'escribe'
const SUITES = WRITING
  ? [
      ['API que escribe (copia local)', () => fromJunit('escribe-api.xml', 'API que escribe (copia local)')],
      ['Navegador que escribe (copia local)', () => fromPlaywright('escribe-e2e.json', 'Navegador que escribe (copia local)')],
    ]
  : [
      ['Unitarias de la app', () => fromVitest('unit-front.json', 'Unitarias de la app')],
      ['Unitarias y seguridad del servidor', () => fromVitest('unit-back.json', 'Unitarias y seguridad del servidor')],
      ['API (solo consultas)', () => fromJunit('api.xml', 'API (solo consultas)')],
      ['Navegador', () => fromPlaywright('e2e.json', 'Navegador')],
    ]
const ran = SUITES.map(([name, load]) => ({ name, ran: load() }))

const count = (list) => ({
  pass: list.filter((t) => t.status === 'pass').length,
  fail: list.filter((t) => t.status === 'fail').length,
  skip: list.filter((t) => t.status === 'skip').length,
})
const all = count(tests)

// Cobertura: [id-del-checklist] en el nombre de la prueba
const byItem = new Map()
for (const t of tests) {
  for (const m of t.name.matchAll(/\[([a-z]+-[a-z0-9-]+)\]/g)) {
    if (!ITEM_IDS.has(m[1])) continue
    if (!byItem.has(m[1])) byItem.set(m[1], [])
    byItem.get(m[1]).push(t)
  }
}
const totalItems = ITEM_IDS.size
// Un punto cuenta como revisado solo si alguna de sus pruebas corrió (no si todas se saltaron)
const covered = [...byItem.values()].filter((ts) => ts.some((t) => t.status !== 'skip')).length

const suiteRows = ran
  .map(({ name, ran: wasRun }) => {
    const c = count(tests.filter((t) => t.suite === name))
    if (!wasRun) return `<tr><td>${esc(name)}</td><td colspan="3" class="muted">No se corrió esta vez</td></tr>`
    return `<tr><td>${esc(name)}</td><td class="n ok">${c.pass}</td><td class="n ${c.fail ? 'bad' : ''}">${c.fail}</td><td class="n muted">${c.skip}</td></tr>`
  })
  .join('')

const failures = tests.filter((t) => t.status === 'fail')
const failureList = failures.length
  ? failures
      .map(
        (t) =>
          `<details class="fail"><summary><b>${esc(t.name)}</b><span class="where">${esc(t.suite)} · ${esc(t.file ?? '')}</span></summary><pre>${esc(t.message || 'Sin mensaje')}</pre></details>`,
      )
      .join('')
  : '<p class="okmsg">Nada falló.</p>'

const notes = tests.filter((t) => t.notes?.length)
const notesList = notes.length
  ? `<ul class="notes">${notes.map((t) => `<li><b>${esc(t.name)}</b>: ${t.notes.map(esc).join(' · ')}</li>`).join('')}</ul>`
  : ''

const coverage = checklist
  .map((s) => {
    const rows = s.items
      .map((i) => {
        const ts = byItem.get(i.id) ?? []
        const c = count(ts)
        const state =
          ts.length === 0
            ? ['manual', 'Solo manual']
            : c.fail
              ? ['bad', `Falla (${c.fail} de ${ts.length})`]
              : c.pass === 0
                ? ['manual', 'Se saltó (falta un usuario o datos para probarlo)']
                : ['ok', `Automatizado (${c.pass})`]
        return `<tr><td class="id">${esc(i.id)}</td><td>${esc(i.what)}</td><td><span class="chip ${state[0]}">${state[1]}</span></td></tr>`
      })
      .join('')
    return `<h3>${esc(s.title)}</h3><table class="cov">${rows}</table>`
  })
  .join('')

const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${WRITING ? 'QA que escribe de EVE' : 'Reporte de QA de EVE'}</title>
<style>
:root{--bg:#f6f5fa;--fg:#1d1a2b;--muted:#6b6680;--line:#e4e1ee;--surface:#fff;--ok:#16794c;--ok-soft:#e3f4ea;--bad:#c23030;--bad-soft:#fde7e7;--accent:#6d32e0}
@media (prefers-color-scheme:dark){:root{--bg:#15131d;--fg:#ece9f5;--muted:#a29db6;--line:#322e42;--surface:#1e1b29;--ok:#5fd39a;--ok-soft:#173126;--bad:#ff8a8a;--bad-soft:#3a1c1f;--accent:#a78bfa;color-scheme:dark}}
body{background:var(--bg);color:var(--fg);font:15px/1.45 system-ui,"Segoe UI",sans-serif;margin:0}
.wrap{max-width:980px;margin:0 auto;padding:24px 16px 60px}
h1{margin:0 0 4px}h2{margin-top:32px}h3{margin:22px 0 6px;font-size:1rem}
.muted{color:var(--muted)}.n{text-align:right;font-variant-numeric:tabular-nums}.ok{color:var(--ok)}.bad{color:var(--bad);font-weight:700}
table{border-collapse:collapse;width:100%;background:var(--surface);border:1px solid var(--line);border-radius:8px}
td,th{padding:7px 10px;border-top:1px solid var(--line);text-align:left;vertical-align:top}th{color:var(--muted);font-weight:600;border-top:0}
.big{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0}.big div{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:10px 14px;min-width:120px}
.big b{display:block;font-size:1.6rem}
details.fail{background:var(--bad-soft);border-radius:8px;margin:8px 0;padding:8px 12px}details.fail summary{cursor:pointer}
.where{display:block;font-size:12px;color:var(--muted)}pre{white-space:pre-wrap;font-size:12.5px;margin:8px 0 0}
.okmsg{color:var(--ok);font-weight:700}
.cov td.id{width:120px;color:var(--muted);font-size:12.5px}.chip{font-size:12px;border-radius:99px;padding:2px 8px;white-space:nowrap}
.chip.ok{background:var(--ok-soft);color:var(--ok)}.chip.bad{background:var(--bad-soft);color:var(--bad)}.chip.manual{background:var(--line);color:var(--muted)}
.notes{font-size:13px;color:var(--muted)}
</style></head><body><div class="wrap">
<h1>${WRITING ? 'QA que escribe (copia local)' : 'Reporte de QA de EVE'}</h1>
<p class="muted">${esc(new Date().toLocaleString('es-CO'))} · API ${esc(API_URL)} · App ${esc(APP_URL)} · Roles con usuario: ${esc([...CONFIGURED_ROLES, ...(EDIL_ADMIN ? ['admin Edil'] : [])].join(', ') || 'ninguno')} · Intentos de cambio rechazados: ${WRITE_PROBES ? 'sí' : 'no'}</p>
<div class="big"><div><b class="ok">${all.pass}</b>pasaron</div><div><b class="${all.fail ? 'bad' : ''}">${all.fail}</b>fallaron</div><div><b class="muted">${all.skip}</b>se saltaron</div><div><b>${covered}/${totalItems}</b>puntos del checklist automatizados</div></div>
<table><tr><th>Pruebas</th><th class="n">Pasaron</th><th class="n">Fallaron</th><th class="n">Saltadas</th></tr>${suiteRows}</table>
<h2>Lo que falló</h2>${failureList}
${notesList ? `<h2>Notas (tiempos de la vista previa)</h2>${notesList}` : ''}
<h2>Checklist: qué revisan las pruebas automáticas</h2>
<p class="muted">${
  WRITING
    ? 'Los puntos que revisa la QA que escribe: crea, cambia y borra en una copia local de la base de prueba, que se borra al terminar. Los que no salen aquí los revisa la QA que solo mira (npm run qa) o siguen siendo a mano.'
    : 'Un punto "Automatizado" lo revisa al menos una prueba en cada corrida. Los "Solo manual" (los que cambian datos, sobre todo) siguen en el checklist para probar a mano en una campaña de prueba.'
}</p>
${coverage}
</div></body></html>`

writeFileSync(join(REPORT, WRITING ? 'escribe.html' : 'index.html'), html)
console.log(
  `${all.pass} pasaron · ${all.fail} fallaron · ${all.skip} saltadas · ${covered}/${totalItems} puntos del checklist ${WRITING ? 'con la QA que escribe' : 'automatizados'}`,
)
