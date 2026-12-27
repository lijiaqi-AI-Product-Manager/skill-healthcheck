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
footer{padding-top:24px;color:#505d75;font-size:14px}
`

export function auditHtml(report: AuditReport, threshold: typeof thresholds[number] = 'error', newOnly = false) {
  const failed = auditFailed(report, threshold, newOnly)
  const zh = getLang() === 'zh'
  const t = (cn: string, en: string) => zh ? cn : en
  const { items } = priorities(report)
  const labels = { error: t('错误', 'Error'), warning: t('警告', 'Warning'), note: t('提示', 'Note') }
  const title = failed ? t('需要处理', 'Review required') : t('通过当前门槛', 'Policy passed')
  const rows = items.map(f => {
    const child = f.script ? 'scripts/' + f.script : f.resource
    const path = f.file + (child ? ' → ' + child : '')
    return `<article><small class="${esc(f.level)}">${labels[f.level]} · ${esc(f.code)}${f.existing ? t(' · 已有', ' · Existing') : ''}</small>
      <code>${esc(path)}</code><p>${esc(explanation(f))}</p></article>`
  }).join('')
  return `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Skill Healthcheck</title>
<style>${css}</style></head><body><main>
<header>Skill Healthcheck <span>${esc(report.dialect)} / ${t('离线审核', 'Offline audit')}</span></header>
<div class="hero"><h1>${title}</h1><p>${report.count} ${t('项技能', 'skills')} · ${t('阻断门槛', 'Fail on')} ${threshold} · ${newOnly ? t('只看新增', 'New only') : t('全部问题', 'All findings')}</p></div>
<section><h2>${t('审核结果', 'Findings')} · ${items.length}</h2>${rows || t('本次检查没有发现问题。', 'No findings in this scan.')}</section>
<footer>${t('包含相对路径，分享前请核对。', 'Includes relative paths. Review before sharing.')}</footer>
</main></body></html>`
}
