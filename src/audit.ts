import { dialects, limits, type SkillManifest, type ManifestItem } from './manifest.js'

export type AuditLevel = 'error' | 'warning' | 'note'
export interface AuditFinding {
  file: string
  code: string
  level: AuditLevel
  script?: string
  resource?: string
  existing: boolean
}
export interface AuditReport {
  schema: 'skill-healthcheck/audit/1'
  dialect: SkillManifest['dialect']
  count: number
  compared: boolean
  added: number
  removed: number
  changed: number
  untrackedResources?: number
  resolved?: { file: string; code: string }[]
  findings: AuditFinding[]
}

const validDigest = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
function validFile(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 4096 && !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\\:]/.test(v)
    && !/[\uD800-\uDFFF]/u.test(v)
    && v.split('/').every(part => part && part !== '.' && part !== '..')
}
function uniqueFiles(items: unknown): boolean {
  return Array.isArray(items) && items.length <= limits.entries && items.every(item => validFile(item?.file))
    && new Set(items.map(item => item.file)).size === items.length
}

/** Parse a stored baseline as data only. Never use its file paths for I/O. */
export function parseManifest(text: string): SkillManifest {
  if (Buffer.byteLength(text) > 16 * 1024 * 1024) throw new Error('Oversized skill baseline')
  const doc = JSON.parse(text.replace(/^\uFEFF/, '')) as SkillManifest
  if (doc?.schema !== 'skill-healthcheck/1' || !dialects.includes(doc.dialect) || (doc.portable !== undefined && doc.portable !== true) || !uniqueFiles(doc.items)) {
    throw new Error('Invalid skill baseline')
  }
  let entries = doc.items.length
  for (const item of doc.items) {
    if (!validDigest(item.digest) || !uniqueFiles(item.scripts) || !item.scripts.every(s => validDigest(s.digest))
      || (item.resources !== undefined && (!uniqueFiles(item.resources) || !item.resources.every(s => validDigest(s.digest))))
      || (item.nameHash !== undefined && !validDigest(item.nameHash))
      || (item.catalogHash !== undefined && !validDigest(item.catalogHash))
      || !Array.isArray(item.diagnostics) || item.diagnostics.length > 64 || new Set(item.diagnostics).size !== item.diagnostics.length
      || !item.diagnostics.every(code => typeof code === 'string' && /^[a-z-]{1,80}$/.test(code))) {
      throw new Error('Invalid skill baseline entry')
    }
    entries += item.scripts.length + (item.resources?.length ?? 0)
    if (entries > limits.entries * limits.depth) throw new Error('Too many baseline entries')
  }
  return doc
}

function level(code: string): AuditLevel {
  switch (code) {
    case 'manual-only': return 'note'
    case 'missing-reference':
    case 'description-from-body': return 'warning'
    default: return 'error'
  }
}

export function auditManifest(current: SkillManifest, baseline?: SkillManifest): AuditReport {
  if (baseline && (baseline.dialect !== current.dialect || baseline.portable !== current.portable)) throw new Error('Baseline dialect mismatch')
  const prior = new Map((baseline?.items ?? []).map(item => [item.file, item]))
  const resolved: { file: string; code: string }[] = []
  const findings: AuditFinding[] = []
  let added = 0, changed = 0, untrackedResources = 0
  for (const item of current.items) {
    const file = item.file
    const old = prior.get(file)
    prior.delete(file)
    for (const code of item.diagnostics) {
      findings.push({ file, code, level: level(code), existing: old?.diagnostics.includes(code) ?? false })
    }
    if (!baseline) continue
    if (!old) {
      added++
      findings.push({ file, code: 'skill-added', level: 'note', existing: false })
    }
    if (old) for (const code of old.diagnostics) {
      if (!item.diagnostics.includes(code)) resolved.push({ file, code })
    }
    const edits = compareScripts(item, old)
    if (old && old.resources === undefined && item.resources !== undefined) untrackedResources++
    if (old?.resources && item.resources) {
      const before = new Map(old.resources.map(r => [r.file, r.digest]))
      for (const r of item.resources) {
        if (before.get(r.file) !== r.digest) edits.push({ file, resource: r.file,
          code: before.has(r.file) ? 'resource-changed' : 'resource-added', level: 'warning', existing: false })
        before.delete(r.file)
      }
      for (const resource of before.keys()) edits.push({ file, resource, code: 'resource-removed', level: 'warning', existing: false })
    }
    if (old && (old.digest !== item.digest || edits.length > 0)) {
      changed++
      if (old.nameHash && item.nameHash && old.nameHash !== item.nameHash) findings.push({ file, code: 'name-changed', level: 'error', existing: false })
      if (old.catalogHash && item.catalogHash && old.catalogHash !== item.catalogHash) findings.push({ file, code: 'catalog-changed', level: 'warning', existing: false })
      else if (old.catalogHash && item.catalogHash && old.digest !== item.digest) findings.push({ file, code: 'instructions-changed', level: 'note', existing: false })
    }
    findings.push(...edits)
  }
  for (const file of prior.keys()) findings.push({ file, code: 'skill-removed', level: 'error', existing: false })
  if (!current.items.length) findings.push({ file: '.', code: 'empty-scan', level: 'error', existing: false })
  return {
    schema: 'skill-healthcheck/audit/1', dialect: current.dialect, count: current.items.length, compared: Boolean(baseline),
    added, removed: prior.size, changed, findings, ...(baseline ? { resolved, untrackedResources } : {}),
  }
}

function compareScripts(item: ManifestItem, old?: ManifestItem): AuditFinding[] {
  const result: AuditFinding[] = []
  const before = new Map((old?.scripts ?? []).map(s => [s.file, s.digest]))
  for (const script of item.scripts) {
    if (before.get(script.file) !== script.digest) {
      const code = before.has(script.file) ? 'script-changed' : 'script-added'
      result.push({ file: item.file, script: script.file, code, level: 'warning', existing: false })
    }
    before.delete(script.file)
  }
  for (const script of before.keys()) result.push({ file: item.file, script, code: 'script-removed', level: 'warning', existing: false })
  return result
}

export const thresholds = ['error', 'warning', 'note', 'never'] as const
export function auditFailed(report: AuditReport, threshold: typeof thresholds[number] = 'error', newOnly = false): boolean {
  if (newOnly && !report.compared) throw new Error('A baseline is required to filter existing findings')
  if (!thresholds.includes(threshold)) throw new Error('Invalid severity threshold')
  return threshold !== 'never' && report.findings.some(f => (!newOnly || !f.existing) && thresholds.indexOf(f.level) <= thresholds.indexOf(threshold))
}
