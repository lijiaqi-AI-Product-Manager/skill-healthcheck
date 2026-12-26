import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { it, describe, expect } from 'vitest'
import { runCheck } from '../src/check.js'
import { checkJson } from '../src/report.js'
import { resolveProvenance, redactText } from '../src/upstream.js'
import { sandbox, skillMd, write } from './helpers.js'

describe('stateless check', () => {
  it('examines installed skills and ignores the user history, explanations and source registry', async () => {
    const s = sandbox('generic')
    write(join(s.home, '.agents/skills/alpha/SKILL.md'), skillMd({ name: 'alpha', description: 'greet' }))
    const result = await runCheck({ cwd: s.project, localOnly: true, explain: true })
    expect(result.verdicts.map(v => v.skill.skill.name)).toEqual(['alpha'])
    expect(result.newEvents).toEqual([])
    expect(result.sessions).toEqual([])
    expect(result.explain).toBeUndefined()
    expect(checkJson(result).mode).toBe('local')
    expect(existsSync(s.SKILL_HEALTHCHECK_HOME)).toBe(false)
  })
  it('recognizes broken manifests without saving their contents', async () => {
    const s = sandbox()
    write(join(s.DSH_HOME, 'skills/x/SKILL.md'), 'invalid')
    const result = await runCheck({ cwd: s.project, localOnly: true })
    expect(result.orphanFindings.map(f => f.code)).toContain('dropped')
    expect(existsSync(s.SKILL_HEALTHCHECK_HOME)).toBe(false)
  })
})
describe('source privacy', () => {
  it('ignores inherited source entries and honors an explicit file binding', async () => {
    const s = sandbox('generic')
    write(join(s.home, '.agents/skills/constructor/SKILL.md'), skillMd({ name: 'constructor', description: 'case' }))
    const out = await runCheck({ cwd: s.project, localOnly: true })
    const skill = out.inventory.active[0]!
    expect((await resolveProvenance(skill, out.platform, {})).kind).toBe('unknown')
    const source = { url: 'https://example.invalid/x', subpath: '', adoptedAt: 1 }
    const p = await resolveProvenance(skill, out.platform, { [skill.file]: source, [skill.skill.name]: { ...source, url: 'https://example.invalid/y' } })
    expect(p).toMatchObject({ kind: 'git', url: source.url })
  })
  it('does not copy credentials or query values from remote errors', () => {
    const message = redactText('Git failed at https://guest:pass@example.invalid/repo?key=secret&second=private')
    expect(message).toContain('example.invalid')
    for (const value of ['pass', 'secret', 'private']) expect(message).not.toContain(value)
  })
})
