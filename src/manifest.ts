/** Portable, local-only project inventories. This module never invokes Git, reads
 * a user profile, evaluates scripts, follows links or stores instruction text. */
import { parse } from 'yaml'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join, resolve, relative, sep } from 'node:path'
import { parseSkillText, type Dialect } from './frontmatter.js'
import { CODEX_SCAN_DEPTH } from './discover.js'

export interface ManifestItem {
  file: string
  /** Names, descriptions, instructions and script contents remain on disk. */
  nameHash?: string
  catalogHash?: string
  digest: string
  scripts: { file: string; digest: string }[]
  resources?: { file: string; digest: string }[]
  diagnostics: string[]
}
export interface SkillManifest {
  schema: 'skill-healthcheck/1'
  dialect: Dialect
  portable?: true
  items: ManifestItem[]
}
export const limits = { entries: 20_000, depth: 24, file: 4 * 1024 * 1024, total: 64 * 1024 * 1024 }
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const normalize = (s: string) => s.replace(/\r\n/g, '\n')
const ignore = new Set(['.git', 'node_modules'])
export const dialects: Dialect[] = ['dsh', 'codex', 'claude-code']

/** Scan exactly one skills directory. Incomplete scans must not look clean. */
export function createManifest(directory: string, dialect: Dialect = 'codex', portable = false): SkillManifest {
  if (!dialects.includes(dialect)) throw new Error('Invalid dialect')
  const base = resolve(directory)
  if (!lstatSync(base).isDirectory()) throw new Error('Expected a skills directory')
  const manifests: string[] = []
  const files = new Set<string>()
  const directories = new Set<string>()
  let count = 0
  let bytes = 0
  function walk(dir: string, depth: number) {
    if (depth > limits.depth) throw new Error('Skill tree is too deep')
    for (const part of readdirSync(dir).sort()) {
      if (ignore.has(part)) continue
      if (++count > limits.entries) throw new Error('Skill tree is too large')
      if (/[\\:\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(part) || /[\uD800-\uDFFF]/u.test(part)) throw new Error('Non-portable path in skill tree')
      const path = join(dir, part)
      const info = lstatSync(path)
      if (info.isSymbolicLink()) throw new Error('Linked content cannot be audited')
      if (info.isDirectory()) {
        directories.add(relative(base, path).split(sep).join('/'))
        walk(path, depth + 1)
      }
      else if (info.isFile()) {
        const file = relative(base, path).split(sep).join('/')
        files.add(file)
        if (part === 'SKILL.md' || (dialect === 'dsh' && !depth && part.endsWith('.md'))) manifests.push(file)
      } else throw new Error('Special file in skill tree')
    }
  }
  walk(base, 0)
  function read(file: string) {
    const path = join(base, file)
    const info = lstatSync(path)
    if (!info.isFile() || info.size > limits.file || (bytes += info.size) > limits.total) throw new Error('Skill input exceeded limits')
    return readFileSync(path)
  }

  const owners = new Map<string, ManifestItem[]>()
  const paths = new Set(manifests.map(f => f.split('/').slice(0, -1).join('/')))
  const scripts = new Map<string, ManifestItem['scripts']>()
  for (const file of [...files].sort()) {
    const parts = file.split('/')
    for (let i = 0; i < parts.length - 1; i++) {
      if (parts[i] !== 'scripts') continue
      const owner = parts.slice(0, i).join('/')
      if (!paths.has(owner) || (!owner && !manifests.includes('SKILL.md'))) continue
      const list = scripts.get(owner) ?? []
      list.push({ file: parts.slice(i + 1).join('/'), digest: hash(read(file)) })
      scripts.set(owner, list)
    }
  }
  const policies = new Map<string, 'manual-only' | 'invalid-policy'>()
  const resources = new Map<string, ManifestItem['scripts']>()
  for (const file of [...files].sort()) {
    const parts = file.split('/')
    for (let i = parts.length - 2; i >= 0; i--) {
      const owner = parts.slice(0, i).join('/')
      if (!paths.has(owner) || (!owner && !manifests.includes('SKILL.md'))) continue
      if (['references', 'assets', 'agents', 'templates'].includes(parts[i]!)) {
        const list = resources.get(owner) ?? []
        const content = read(file)
        const local = parts.slice(i).join('/')
        list.push({ file: local, digest: hash(content) })
        if (dialect === 'codex' && local === 'agents/openai.yaml') {
          try {
            const doc = parse(new TextDecoder('utf-8', { fatal: true }).decode(content), { maxAliasCount: 20 })
            const value = doc?.policy?.allow_implicit_invocation
            if (!doc || typeof doc !== 'object' || Array.isArray(doc) ||
                ('policy' in doc && (!doc.policy || typeof doc.policy !== 'object' || Array.isArray(doc.policy))) ||
                (value !== undefined && typeof value !== 'boolean')) policies.set(owner, 'invalid-policy')
            else if (value === false) policies.set(owner, 'manual-only')
          } catch { policies.set(owner, 'invalid-policy') }
        }
        resources.set(owner, list)
      }
      break
    }
  }
  const items = manifests.sort().map((file): ManifestItem => {
    const data = read(file)
    const raw = normalize(new TextDecoder('utf-8', { fatal: true }).decode(data))
    const parts = file.split('/')
    const dir = parts.slice(0, -1).join('/')
    const parsed = parseSkillText(raw, { dialect, dirName: parts.at(-2) ?? basename(base) })
    const item: ManifestItem = { file, digest: hash(raw), scripts: dir || file === 'SKILL.md' ? scripts.get(dir) ?? [] : [], diagnostics: [] }
    if (dir || file === 'SKILL.md') item.resources = resources.get(dir) ?? []
    if (dialect === 'codex' ? parts.length > CODEX_SCAN_DEPTH : parts.length !== 2 && !(dialect === 'dsh' && !dir)) {
      item.diagnostics.push('nested')
    }
    if (dialect !== 'dsh' && parts.some(part => part.startsWith('.'))) item.diagnostics.push('hidden')
    if (dialect === 'claude-code' && dir.toLowerCase() === 'synced') item.diagnostics.push('reserved-folder')
    if (portable) {
      const folder = parts.at(-2) ?? basename(base)
      try {
        const block = /^---\s*?\n([^]*?)\n---[ \t]*(?:\n|$)/.exec(raw)
        const header = block && parse(block[1]!, { maxAliasCount: 20 })
        const name = header?.name
        if (typeof name !== 'string' || [...name].length > 64 || !/^[\p{Ll}\p{Lo}0-9]+(?:-[\p{Ll}\p{Lo}0-9]+)*$/u.test(name)) {
          item.diagnostics.push('portable-name')
        } else if (folder !== name) item.diagnostics.push('folder-mismatch')
        if (typeof header?.description !== 'string' || !header.description.trim() || [...header.description].length > 1024) {
          item.diagnostics.push('portable-description')
        }
        if (header?.metadata !== undefined && (!header.metadata || typeof header.metadata !== 'object' ||
            Array.isArray(header.metadata) || Object.values(header.metadata).some(v => typeof v !== 'string'))) {
          item.diagnostics.push('portable-metadata')
        }
      } catch { item.diagnostics.push('portable-header') }
    }
    const policy = policies.get(dir)
    if (policy) item.diagnostics.push(policy)
    if (!parsed.ok) item.diagnostics.push(parsed.code)
    else {
      const { name, description, whenToUse, invocation, notes } = parsed.skill
      if (dir || file === 'SKILL.md') {
        const body = parsed.skill.body.replace(/```[^]*?(?:```|$)|~~~[^]*?(?:~~~|$)|`[^`\n]*`/g, '')
        for (const match of body.matchAll(/\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+"[^"\n]*")?\s*\)/g)) {
          const target = (match[1] ?? match[2] ?? '').split(/[?#]/, 1)[0]!
          if (!target || /^(?:[a-z]+:|[/$~{])/i.test(target)) continue
          let path: string
          try { path = decodeURIComponent(target).replace(/^(\.\/)+/, '') } catch { continue }
          if (!/^(scripts|references|assets|agents|templates)\//.test(path)) continue
          const local = (dir ? dir + '/' : '') + path.replace(/\/$/, '')
          if (!files.has(local) && !directories.has(local)) {
            item.diagnostics.push('missing-reference')
            break
          }
        }
      }
      item.nameHash = hash(name)
      item.catalogHash = hash(JSON.stringify([name, description, whenToUse, invocation]))
      for (const note of notes ?? []) item.diagnostics.push(note.code)
      if (!invocation.modelInvocable) item.diagnostics.push('manual-only')
      const siblings = owners.get(name) ?? []
      siblings.push(item)
      owners.set(name, siblings)
    }
    return item
  })
  for (const group of owners.values()) {
    if (group.length > 1) for (const item of group) item.diagnostics.push('duplicate-name')
  }
  return { schema: 'skill-healthcheck/1', dialect, items, ...(portable ? { portable: true } : {}) }
}
