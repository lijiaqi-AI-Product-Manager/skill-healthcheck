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
  hidden: ['目录隐藏，检查宿主的扫描范围。', 'Check whether hidden directories are scanned.'],
  nested: ['目录层级超出宿主的扫描范围。', 'Move the skill within the host scan depth.'],
}

function explanation(f: AuditFinding) {
  const pair = advice[f.code] ?? ['按宿主规则检查技能声明。', 'Review the skill header against the host rules.']
  return pair[getLang() === 'zh' ? 0 : 1]
}

export function auditText(report: AuditReport): string {
  const zh = getLang() === 'zh'
  const summary = zh ? `技能 ${report.count} 项，发现 ${report.findings.length} 项提示` : `${report.count} skills, ${report.findings.length} findings`
  const counts = report.compared ? `  +${report.added}  ~${report.changed}  -${report.removed}` : ''
  const lines = report.findings.map(f => {
    const previous = f.existing ? zh ? ' (已有)' : ' (existing)' : ''
    const path = safeText(f.file + (f.script ? ' → scripts/' + f.script : f.resource ? ' → ' + f.resource : ''))
    return `[${f.level}] ${path}  ${f.code}${previous}  ${explanation(f)}`
  })
  return [report.dialect + ' · ' + summary + counts, ...lines].join('\n')
}

export function auditSarif(report: AuditReport) {
  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [{
      tool: { driver: { name: 'skill-healthcheck' } },
      results: report.findings.map(f => ({
        ruleId: f.code,
        level: f.level,
        message: { text: explanation(f) + (f.script ? ' (scripts/' + safeText(f.script) + ')' : f.resource ? ' (' + safeText(f.resource) + ')' : '') },
        ...(report.compared ? { baselineState: f.existing ? 'unchanged' : 'new' } : {}),
        ...(f.file === '.' ? {} : { locations: [{ physicalLocation: {
          artifactLocation: { uri: f.file.split('/').map(encodeURIComponent).join('/') },
        } }] }),
      })),
    }],
  }
}
