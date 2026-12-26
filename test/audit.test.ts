import { join } from 'node:path'
import { it, describe, expect } from 'vitest'
import { createManifest } from '../src/manifest.js'
import { auditManifest, auditFailed, parseManifest } from '../src/audit.js'
import { skillMd, write, tmp } from './helpers.js'

const sample = () => {
  const dir = tmp()
  write(join(dir, 'x/SKILL.md'), skillMd({ name: 'hello', description: 'greet' }))
  return { dir, baseline: createManifest(dir) }
}
describe('risk-aware comparisons', () => {
  it('distinguishes catalog edits from instruction changes, counts one modified skill', () => {
    const { dir, baseline } = sample()
    const file = join(dir, 'x/SKILL.md')
    write(file, skillMd({ name: 'hello', description: 'greet' }, 'more detail'))
    const note = auditManifest(createManifest(dir), baseline)
    expect(note.findings.map(f => f.code)).toEqual(['instructions-changed'])
    expect(auditFailed(note, 'warning')).toBe(false)
    expect(auditFailed(note, 'note')).toBe(true)
    write(file, skillMd({ name: 'world', description: 'ask' }))
    const change = auditManifest(createManifest(dir), baseline)
    expect(change.changed).toBe(1)
    expect(change.findings.map(f => f.code)).toEqual(['name-changed', 'catalog-changed'])
    expect(auditFailed(change)).toBe(true)
    expect(auditFailed(change, 'never')).toBe(false)
  })
  it('shows additions, removals and script-only edits', () => {
    const { dir } = sample()
    const put = (file: string, value: string) => write(join(dir, 'x/scripts', file), value)
    put('a', '1')
    put('b', '2')
    const old = createManifest(dir)
    put('b', '3')
    put('c', '4')
    const now = createManifest(dir)
    now.items[0]!.scripts.shift()
    const r = auditManifest(now, old)
    expect(r.changed).toBe(1)
    expect(r.findings.map(f => f.code)).toEqual(['script-changed', 'script-added', 'script-removed'])
    expect(auditFailed(r, 'warning')).toBe(true)
    expect(auditFailed(r)).toBe(false)
    const empty = createManifest(tmp())
    expect(auditManifest(now, empty).added).toBe(1)
    expect(auditManifest(empty, old).removed).toBe(1)
    expect(auditFailed(auditManifest(empty))).toBe(true)
  })
  it('preserves existing diagnostics and limits the new-only gate to new faults', () => {
    const { dir } = sample()
    write(join(dir, 'bad/SKILL.md'), 'invalid')
    const before = createManifest(dir)
    const same = auditManifest(before, before)
    expect(auditFailed(same)).toBe(true)
    expect(auditFailed(same, 'error', true)).toBe(false)
    expect(() => auditFailed(auditManifest(before), 'error', true)).toThrow()
    write(join(dir, 'broken/SKILL.md'), 'invalid')
    expect(auditFailed(auditManifest(createManifest(dir), before), 'error', true)).toBe(true)
  })
})

describe('baseline format', () => {
  it('round trips across UTF-8 tools and rejects mixed dialects', () => {
    const { dir, baseline } = sample()
    expect(parseManifest('\uFEFF' + JSON.stringify(baseline))).toEqual(baseline)
    expect(() => auditManifest(createManifest(dir, 'dsh'), baseline)).toThrow()
  })
  it.each(['../x','/private','..\\x','a//x','C:/data','x\nfake'])('rejects ambiguous path %j', file => {
    const { baseline } = sample()
    baseline.items[0]!.file = file
    expect(() => parseManifest(JSON.stringify(baseline))).toThrow()
  })
  it('rejects duplicate entries, corrupted digests, broken metadata and invalid versions', () => {
    const { baseline } = sample()
    const item = baseline.items[0]!
    for (const doc of [null, {}, { ...baseline, schema: 'wrong' }, { ...baseline, items: [item, item] },
      ...[{ digest: 'bad' }, { diagnostics: [2] }, { scripts: [{}] }].map(update => ({ ...baseline, items: [{ ...item, ...update }] }))]) {
      expect(() => parseManifest(JSON.stringify(doc))).toThrow()
    }
  })
})
