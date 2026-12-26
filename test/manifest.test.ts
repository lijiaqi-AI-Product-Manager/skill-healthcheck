import { join } from 'node:path'
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { it, describe, expect } from 'vitest'
import { createManifest, limits } from '../src/manifest.js'
import { skillMd, write, tmp } from './helpers.js'

describe('portable manifests', () => {
  it('is stable across moves and CRLF without storing private text or home paths', () => {
    const root = tmp(), clone = tmp(), doc = skillMd({ name: 'private-name', description: 'secret summary' }, 'PRIVATE BODY')
    write(join(root, 'x/SKILL.md'), doc)
    write(join(clone, 'x/SKILL.md'), doc.replace(/\n/g, '\r\n'))
    for (const dir of [clone, root]) write(join(dir, 'x/scripts/run.js'), 'throw Error("never execute")')
    const value = createManifest(root)
    expect(value).toEqual(createManifest(clone))
    expect(value.items[0]!.scripts[0]!.file).toBe('run.js')
    for (const secret of ['private-name', 'secret summary', 'PRIVATE BODY', root, 'never execute']) expect(JSON.stringify(value)).not.toContain(secret)
  })
  it('flags duplicate names on both sides, even with unrelated invalid entries', () => {
    const dir = tmp()
    for (const name of ['b','a']) write(join(dir, name, 'SKILL.md'), skillMd({ name: 'same', description: 'test' }))
    write(join(dir, 'c/SKILL.md'), 'unreadable')
    const { items } = createManifest(dir)
    expect(items.map(i => i.file)).toEqual(['a/SKILL.md', 'b/SKILL.md', 'c/SKILL.md'])
    expect(items.slice(0, 2).every(i => i.diagnostics.includes('duplicate-name'))).toBe(true)
    expect(items[2]?.diagnostics.length).toBeGreaterThan(0)
  })
  it('detects a deep skill according to its agent dialect', () => {
    const dir = tmp()
    write(join(dir, 'group/demo/SKILL.md'), skillMd({ name: 'demo', description: 'cap' }))
    expect(createManifest(dir, 'codex').items[0]?.diagnostics).toEqual([])
    expect(createManifest(dir, 'claude-code').items[0]?.diagnostics).toContain('nested')
    expect(createManifest(dir, 'dsh').items[0]?.diagnostics).toContain('nested')
  })
  it('recognizes flat DSH manifests without treating unrelated flat files as Codex skills', () => {
    const dir = tmp()
    write(join(dir, 'demo.md'), skillMd({ name: 'demo', description: 'sample' }))
    expect(createManifest(dir, 'dsh').items).toHaveLength(1)
    expect(createManifest(dir).items).toHaveLength(0)
  })
})

describe('manifest read boundaries', () => {
  it('fails on oversized and invalid instruction files instead of inventing a clean result', () => {
    const dir = tmp()
    mkdirSync(join(dir, 's'))
    for (const content of [Buffer.alloc(limits.file + 1), Buffer.from([0xff])]) {
      writeFileSync(join(dir, 's/SKILL.md'), content)
      expect(() => createManifest(dir)).toThrow()
    }
  })
  it('rejects directory links including cycles', () => {
    const dir = tmp()
    symlinkSync(dir, join(dir, 'loop'), 'junction')
    expect(() => createManifest(dir)).toThrow(/Linked/)
  })
})
