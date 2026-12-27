import { icons, credit } from './icons.js'
import { auditFailed, type AuditReport, type thresholds } from './audit.js'
import { explanation, priorities } from './audit-report.js'
import { getLang } from './i18n.js'
import { safeText } from './report.js'

const esc = (text: string) => safeText(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')

const css = `
*{box-sizing:border-box}
body{margin:0;background:#f8f9fc;color:#19233b;font:16px/1.6 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{max-width:1040px;margin:auto;padding:clamp(16px,5vw,56px)}
header,footer{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header{font-weight:700;letter-spacing:-.3px}
header span{margin-left:auto;font-weight:500;color:#505d75}
h1{font-size:clamp(30px,5vw,50px);letter-spacing:-.04em;line-height:1.2;margin:.4em 0}
.hero{padding-block:clamp(24px,5vw,54px)}
p{margin:4px 0;color:#505d75}
section{background:white;border:1px solid #e1e5ef;border-radius:20px;padding:clamp(16px,3.5vw,36px)}
h2{font-size:20px;margin:0 0 16px}
article{padding:20px 0;border-top:1px solid #e5e8f0;break-inside:avoid}
article:last-child{padding-bottom:0}
small{font-weight:650;font-size:13px;color:#5448b0}
.error{color:#ac2444}.warning{color:#924800}
code{display:block;font-size:15px;margin:6px 0;font-weight:600}
header svg{width:34px;height:34px;color:#5745cf}
.hero{display:flex;align-items:center;justify-content:space-between;gap:32px}
.meter{display:flex;gap:22px;align-items:center;min-width:240px}
.ring{flex-shrink:0;width:122px;aspect-ratio:1;border-radius:50%;display:grid;place-items:center}
.ring strong{font-size:30px;background:#f8f9fc;width:94px;aspect-ratio:1;border-radius:50%;display:grid;place-items:center}
dl{margin:0;flex:1}dl div{display:flex;align-items:center;gap:10px;padding:3px 0}
dt{display:flex;align-items:center;gap:8px;font-size:14px}dt:before{content:"";width:10px;height:10px;background:var(--dot);border-radius:50%}
dd{margin-left:auto;font-variant-numeric:tabular-nums;font-weight:700}
@media(max-width:700px){.hero{align-items:stretch;flex-direction:column;gap:20px}.meter{max-width:320px;min-width:0}.ring{width:94px}.ring strong{width:72px;font-size:22px}}
fieldset{margin:0 0 20px;padding:0;display:flex;flex-wrap:wrap;gap:6px;border:0;min-width:0}
.sr{position:absolute;clip-path:inset(50%);height:1px;width:1px;overflow:hidden}
label{display:flex;gap:6px;align-items:center;min-height:44px;padding:7px 14px;border-radius:40px;background:#eef0f7;color:#414e67;cursor:pointer}
input{accent-color:#5448b0;margin:0}
label:has(:checked){background:#e5e1ff;color:#372391;font-weight:650}
label:has(:focus-visible),summary:focus-visible{outline:3px solid #5745cf;outline-offset:3px}
@media screen{
section:has(#error:checked) article:not([data-level=error]),
section:has(#warning:checked) article:not([data-level=warning]),
section:has(#note:checked) article:not([data-level=note]),
section:has(#fresh:checked) article[data-old=true]{display:none}
}
@media(max-width:520px){
  header span{margin:0;font-size:13px}header{gap:6px 10px}
  aside{gap:4px;padding:12px 0}section{border-radius:14px}
  label{padding:7px 10px;font-size:14px}code{font-family:Consolas,monospace}
}
@media(forced-colors:active){.ring{display:none}label:has(:checked){border:2px solid Highlight}}
@media print{main{padding:0}fieldset,.ring{display:none}body,section{background:white}section{padding:0;border:0}}
aside{border-top:1px solid #dce1ef;padding:18px 0 24px;display:flex;gap:16px;flex-wrap:wrap;justify-content:space-between}
summary{display:flex;align-items:center;min-height:44px;cursor:pointer;color:#107459;gap:8px;font-weight:650}
summary svg:last-child{width:16px}
details[open] summary svg:last-child{transform:rotate(90deg)}
aside p{align-self:center}aside ul{padding-left:22px}
footer{padding-top:24px;color:#505d75;font-size:14px}
`

export function auditHtml(report: AuditReport, threshold: typeof thresholds[number] = 'error', newOnly = false) {
  const failed = auditFailed(report, threshold, newOnly)
  const zh = getLang() === 'zh'
  const t = (cn: string, en: string) => zh ? cn : en
  const { items, counts } = priorities(report)
  const labels = { error: t('错误', 'Error'), warning: t('警告', 'Warning'), note: t('提示', 'Note') }
  const end = items.length || 1
  const a = counts.error * 100 / end
  const b = (counts.error + counts.warning) * 100 / end
  const palette = { error: '#cf3b59', warning: '#d58717', note: '#6555d5' }
  const chart = items.length ? `conic-gradient(${palette.error} ${a}%,${palette.warning} ${a}% ${b}%,${palette.note} ${b}%)` : '#d7dee9'
  const meter = `<div class="meter"><div class="ring" aria-hidden="true" style="background:${chart}"><strong>${items.length}</strong></div>
    <dl>${(['error', 'warning', 'note'] as const).map(k => `<div style="--dot:${palette[k]}"><dt>${labels[k]}</dt><dd>${counts[k]}</dd></div>`).join('')}</dl></div>`
  const title = failed ? t('需要处理', 'Review required') : t('通过当前门槛', 'Policy passed')
  const limit = threshold === 'never' ? t('不阻断', 'Never') : labels[threshold]
  const filters = [
    ['all', t('全部', 'All'), items.length], ['error', labels.error, counts.error],
    ['warning', labels.warning, counts.warning], ['note', labels.note, counts.note],
    ['fresh', t('新增', 'New'), report.compared && items.some(f => f.existing) ? items.filter(f => !f.existing).length : 0],
  ] as const
  const bar = items.length ? `<fieldset><legend class="sr">${t('筛选结果', 'Filter results')}</legend>${filters.filter(x => x[2]).map(([id, label, n]) =>
    `<label><input id="${id}" type="radio" name="filter" ${id === 'all' ? 'checked' : ''}>${label} ${n}</label>`).join('')}</fieldset>` : ''
  const fixed = report.resolved ?? []
  const changes = report.compared ? `<aside><p>${t('与基线相比', 'Compared with baseline')} ·
    ${t('新增', 'Added')} ${report.added} · ${t('修改', 'Changed')} ${report.changed} · ${t('移除', 'Removed')} ${report.removed}</p>
    ${fixed.length ? `<details><summary>${icons.fixed}${t('已修复', 'Resolved')} ${fixed.length} ${icons.more}</summary>
    <ul>${fixed.map(x => `<li>${esc(x.file)} · ${esc(x.code)}</li>`).join('')}</ul></details>` : ''}</aside>` : ''
  const rows = items.map(f => {
    const child = f.script ? 'scripts/' + f.script : f.resource
    const path = f.file + (child ? ' → ' + child : '')
    return `<article data-level="${esc(f.level)}" data-old="${Boolean(f.existing)}"><small class="${esc(f.level)}">${labels[f.level]} · ${esc(f.code)}${f.existing ? t(' · 已有', ' · Existing') : ''}</small>
      <code>${esc(path)}</code><p>${esc(explanation(f))}</p></article>`
  }).join('')
  return `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Skill Healthcheck</title>
<style>${css}</style></head><body><main>
<header>${icons.brand}Skill Healthcheck <span>${esc(report.dialect)} / ${t('离线审核', 'Offline audit')}</span></header>
<div class="hero"><div><h1>${title}</h1><p>${report.count} ${t('项技能', 'skills')} · ${t('阻断门槛', 'Fail on')} ${limit} · ${newOnly ? t('仅新增问题影响结论', 'Gate new findings only') : t('按全部问题判定', 'Gate all findings')}</p></div>${meter}</div>
${report.untrackedResources ? `<p>${t('部分配套文件无法对比，请更新可信快照。涉及技能', 'Refresh the trusted baseline. Skills without resource history')} ${report.untrackedResources}</p>` : ''}
${changes}<section><h2>${t('审核结果', 'Findings')} · ${items.length}</h2>${bar}${rows || t('本次检查没有发现问题。', 'No findings in this scan.')}</section>
<footer>${icons.shield}${t('包含相对路径，分享前请核对。', 'Includes relative paths. Review before sharing.')}</footer>
</main>${credit}</body></html>`
}
