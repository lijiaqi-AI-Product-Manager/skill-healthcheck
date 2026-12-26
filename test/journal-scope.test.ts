import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { detectPlatform } from '../src/platforms.js'
import { buildInventory } from '../src/discover.js'
import { record, Store } from '../src/journal.js'
import { sandbox, skillMd, write } from './helpers.js'

describe('history boundaries', () => {
  it('does not invent an uninstall when switching between hosts', () => {
    const s = sandbox()
    write(join(s.DSH_HOME, 'skills/d/SKILL.md'), skillMd({ name: 'd', description: 'd' }))
    write(join(s.home, '.claude/skills/c/SKILL.md'), skillMd({ name: 'c', description: 'c' }))
    const run = (platform: 'dsh' | 'generic') => record(buildInventory(detectPlatform({ platform, cwd: s.project })))
    run('dsh')
    expect(run('generic').map(e => e.kind)).toEqual(['baseline'])
    expect(run('dsh')).toEqual([])
    expect(run('generic')).toEqual([])
  })
  it('does not lose a child workspace when a sibling is scanned', () => {
    const s = sandbox('generic')
    const run = (dir: string) => record(buildInventory(detectPlatform({ cwd: join(s.project, dir) })))
    write(join(s.project, 'a/.agents/skills/c/SKILL.md'), skillMd({ name: 'c', description: 'c' }))
    run('a')
    expect(run('b')).toEqual([])
    expect(run('a')).toEqual([])
  })
  it('keeps the previous complete view when a root is unreadable', () => {
    const s = sandbox()
    write(join(s.DSH_HOME, 'skills/d/SKILL.md'), skillMd({ name: 'd', description: 'd' }))
    const inv = buildInventory(detectPlatform({ cwd: s.project }))
    record(inv)
    const store = new Store()
    expect(record({ ...inv, active: [], errors: [{ path: 'x', reason: 'offline' }] }, store)).toEqual([])
    expect(store.writeError).toBeTruthy()
    expect(record(inv)).toEqual([])
  })
  it('retries a real edit after the event log could not be written', () => {
    const s = sandbox()
    const file = join(s.DSH_HOME, 'skills/d/SKILL.md')
    const scan = () => buildInventory(detectPlatform({ cwd: s.project }))
    write(file, skillMd({ name: 'd', description: 'first' }))
    record(scan())
    write(file, skillMd({ name: 'd', description: 'next' }))
    const store = new Store()
    store.append = () => { throw new Error('disk full') }
    expect(record(scan(), store)).toEqual([])
    expect(record(scan()).map(e => e.kind)).toEqual(['changed'])
  })
  it('does not treat names from the Object prototype as existing scripts', () => {
    const s = sandbox()
    const dir = join(s.DSH_HOME, 'skills/d')
    const scan = () => buildInventory(detectPlatform({ cwd: s.project }))
    write(join(dir, 'SKILL.md'), skillMd({ name: 'd', description: 'first' }))
    record(scan())
    write(join(dir, 'scripts/constructor'), 'hello')
    write(join(dir, 'scripts/__proto__'), 'world')
    expect(record(scan())[0]?.diff?.scriptsAdded).toEqual(['__proto__','constructor'])
  })
})
