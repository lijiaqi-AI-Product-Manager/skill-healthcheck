import { getLang } from './i18n.js'
import { safeText } from './report.js'
import type { AuditFinding, AuditReport } from './audit.js'

const advice: Record<string, [string, string]> = {
  'resource-changed': ['复核配套文件内容及用途。', 'Review the changed supporting file.'],
  'resource-added': ['确认新文件的来源和用途。', 'Confirm the new file’s source and purpose.'],
  'resource-removed': ['核对引用是否仍然有效。', 'Check for references to the removed file.'],
  'empty-scan': ['没有发现技能，检查目录和宿主类型。', 'No skills found. Check the root and dialect.'],
  'name-changed': ['名称有变，核对调用入口。', 'Check references to the renamed skill.'],
  'catalog-changed': ['核对触发描述和调用权限。', 'Review the trigger and invocation policy.'],
  'instructions-changed': ['检查指令或元数据的改动。', 'Review instruction or metadata edits.'],
  'script-changed': ['复核脚本行为和权限。', 'Review script behavior and permissions.'],
  'script-added': ['执行前先审核新增脚本。', 'Review the added script before running it.'],
  'script-removed': ['检查是否仍有指令依赖已删脚本。', 'Check references to the removed script.'],
  'skill-added': ['核对新技能的职责和触发条件。', 'Review the new skill and its trigger.'],
  'skill-removed': ['确认删除是否符合预期。', 'Confirm this removal is intended.'],
  'duplicate-name': ['同一宿主下名称重复，核对优先级。', 'Check precedence for duplicate names.'],
  'manual-only': ['仅允许手动调用。', 'Manual invocation only.'],
  'missing-reference': ['检查正文中指向配套目录的链接及大小写。', 'Check local support links and filename case.'],
  'invalid-policy': ['检查 agents/openai.yaml 中 policy 的结构和调用开关的布尔值。', 'Check policy and the boolean invocation flag in agents/openai.yaml.'],
  'portable-name': ['明确声明不超过 64 字符的规范名称。', 'Declare a portable name of 1–64 characters.'],
  'folder-mismatch': ['让技能目录名与 name 一致。', 'Match the directory name to the declared name.'],
  'portable-description': ['填写 1 至 1024 字符的描述。', 'Supply a description of 1–1024 characters.'],
  'portable-metadata': ['metadata 的值须是字符串。', 'Use a string map for metadata.'],
  'portable-header': ['修复开头的 YAML 声明。', 'Fix the opening YAML header.'],
  'missing-frontmatter': ['用两行 --- 包围文件开头的 YAML。', 'Wrap the opening YAML between two --- lines.'],
  'missing-name-or-description': ['补齐非空的 name 与 description。', 'Supply nonempty name and description fields.'],
  'invalid-name': ['核对名称长度、保留词和特殊字符。', 'Check name length, reserved words and punctuation.'],
  'invalid-yaml': ['检查缩进、引号、重复键和字段类型。', 'Check indentation, quotes, duplicate keys and field types.'],
  'frontmatter-ignored': ['先修正声明，宿主已忽略这些字段。', 'Fix the header. The host ignored these fields.'],
  'description-from-body': ['补充 description，避免将正文首行用作摘要。', 'Add a description instead of relying on the opening line.'],
  'reserved-folder': ['将自定义技能移出保留目录。', 'Move custom skills out of the reserved folder.'],
  hidden: ['目录隐藏，检查宿主的扫描范围。', 'Check whether hidden directories are scanned.'],
  nested: ['目录层级超出宿主的扫描范围。', 'Move the skill within the host scan depth.'],
}

export function explanation(f: AuditFinding) {
  const pair = (Object.hasOwn(advice, f.code) ? advice[f.code] : undefined) ?? ['按宿主规则检查技能声明。', 'Review the skill header against the host rules.']
  return pair[getLang() === 'zh' ? 0 : 1]
}

export function priorities(report: AuditReport) {
  const counts = { error: 0, warning: 0, note: 0 }
  for (const f of report.findings) counts[f.level]++
  const rank = { error: 0, warning: 1, note: 2 }
  const items = [...report.findings].sort((a, b) => Number(a.existing) - Number(b.existing) || rank[a.level] - rank[b.level])
  return { counts, items }
}

export function auditText(report: AuditReport): string {
  const zh = getLang() === 'zh'
  const summary = zh ? `技能 ${report.count} 项，发现 ${report.findings.length} 项提示` : `${report.count} skills, ${report.findings.length} findings`
  const counts = report.compared ? `  +${report.added}  ~${report.changed}  -${report.removed}` : ''
  const { items, counts: c } = priorities(report)
  const totals = zh ? `错误 ${c.error} · 警告 ${c.warning} · 提示 ${c.note}` : `Errors ${c.error} · Warnings ${c.warning} · Notes ${c.note}`
  const lines = items.map(f => {
    const previous = f.existing ? zh ? ' (已有)' : ' (existing)' : ''
    const path = safeText(f.file + (f.script ? ' → scripts/' + f.script : f.resource ? ' → ' + f.resource : ''))
    return `[${f.level}] ${path}  ${f.code}${previous}  ${explanation(f)}`
  })
  if (report.untrackedResources) lines.push((zh ? '旧快照缺少配套文件记录，请更新可信快照。涉及技能 ' : 'Refresh the trusted baseline to track support files for these skills: ') + report.untrackedResources)
  if (report.resolved?.length) lines.push((zh ? '已修复 ' : 'Resolved ') + report.resolved.length)
  return [report.dialect + ' · ' + summary + counts, totals, ...lines].join('\n')
}

export function auditSarif(report: AuditReport, prefix = '') {
  if (prefix && (/[\\:\x00-\x1f\x7f]/.test(prefix) || prefix.split('/').some(p => !p || p === '.' || p === '..'))) {
    throw new RangeError('Invalid SARIF prefix')
  }
  function uri(f: AuditFinding) {
    const child = f.script ? 'scripts/' + f.script : f.resource
    const path = child && !f.code.endsWith('-removed') ? f.file.slice(0, f.file.lastIndexOf('/') + 1) + child : f.file
    return (prefix ? prefix + '/' + path : path).split('/').map(encodeURIComponent).join('/')
  }
  const descriptors = new Map<string, AuditFinding>()
  for (const f of report.findings) descriptors.set(f.code, f)
  const rules = [...descriptors.values()].map(f => ({
    id: f.code, shortDescription: { text: explanation(f) },
    defaultConfiguration: { level: f.level }, help: { text: explanation(f) },
  }))
  const indices = new Map(rules.map((rule, index) => [rule.id, index]))
  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [{
      tool: { driver: { name: 'skill-healthcheck', rules } },
      results: report.findings.map(f => ({
        ruleId: f.code, ruleIndex: indices.get(f.code)!,
        level: f.level,
        message: { text: explanation(f) + (f.script ? ' (scripts/' + safeText(f.script) + ')' : f.resource ? ' (' + safeText(f.resource) + ')' : '') },
        ...(report.compared ? { baselineState: f.existing ? 'unchanged' : 'new' } : {}),
        ...(f.file === '.' ? {} : { locations: [{ physicalLocation: {
          artifactLocation: { uri: uri(f) },
        } }] }),
      })),
    }],
  }
}
