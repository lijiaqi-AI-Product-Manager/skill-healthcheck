import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runCheck } from '../src/check.js'
import { catalogTimeline, type SessionSummary } from '../src/sessions.js'
import { checkJson } from '../src/report.js'
import { sandbox, skillMd, write } from './helpers.js'

describe('per-agent findings', () => {
  it('does not report another agent’s broken manifest against the healthy copy', async () => {
    const s = sandbox('generic')
    write(join(s.home, '.claude/skills/shared/SKILL.md'), '---\nname: shared\ndescription: [broken\n---\nBody\n')
    write(join(s.home, '.agents/skills/shared/SKILL.md'), skillMd({ name: 'shared', description: 'OK' }))
    const result = await runCheck({ cwd: s.project, offline: true, sessions: false })
    const rows = checkJson(result).skills
    expect(rows).toHaveLength(2)
    expect(rows.find(r => r.source === 'user-claude')?.state).toBe('broken')
    expect(rows.find(r => r.source === 'user-agents')?.findings).toEqual([])
    expect(rows.find(r => r.source === 'user-agents')?.state).toBe('unchecked')
  })

  it('separates concurrent catalog histories by format, retaining edits within one', () => {
    const sample = (format: 'claude-code' | 'codex', t: number, description: string): SessionSummary => ({
      id: String(t), format, days: {}, skillCalls: [], catalogs: [{ t, entries: [{ name: 'x', description }] }],
    })
    const timeline = catalogTimeline([sample('claude-code', 1, 'Alpha'), sample('codex', 2, 'Beta'), sample('claude-code', 3, 'Gamma')])
    expect(timeline.changes).toEqual([expect.objectContaining({ from: 'Alpha', to: 'Gamma', prevT: 1, t: 3 })])
  })
})
