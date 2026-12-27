import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { auditManifest } from '../src/audit.js'
import { auditSarif, auditText } from '../src/audit-report.js'
import { createManifest } from '../src/manifest.js'
import { sandbox, skillMd, write, tmp } from './helpers.js'

function cli(...args: string[]) {
  return spawnSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' })
}
describe('project mode', () => {
  it('runs snapshot to audit on a clean profile without creating a journal', () => {
    const s = sandbox('generic')
    const file = join(s.project, 'example/SKILL.md')
    write(file, skillMd({ name: 'one', description: 'first' }))
    const listing = cli('ls', '--local-only', '--json', '--cwd', s.project)
    expect(listing.status).toBe(0)
    expect(JSON.parse(listing.stdout).runtime).toEqual([])
    expect(existsSync(s.SKILL_HEALTHCHECK_HOME)).toBe(false)
    const snapshot = cli('snapshot', s.project)
    expect(snapshot.status).toBe(0)
    const baseline = join(s.root, 'checks.json')
    write(baseline, snapshot.stdout)
    write(file, skillMd({ name: 'one', description: 'other' }))
    const result = cli('audit', s.project, '--baseline', baseline, '--fail-on', 'warning', '--json')
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout)).toMatchObject({ count: 1, changed: 1, failed: true })
    expect(existsSync(s.SKILL_HEALTHCHECK_HOME)).toBe(false)
  })
  it('does not confuse bad arguments with a policy violation', () => {
    const dir = tmp()
    const page = cli('audit', dir, '--html', '--lang', 'en')
    expect(page.status).toBe(1)
    expect(page.stdout).toContain('Review required')
    expect(cli('audit', dir, '--html', '--sarif').status).toBe(2)
    expect(cli('audit', dir, '--sarif', '--sarif-prefix', '../x').status).toBe(2)
    expect(cli('audit', dir, '--new-only').status).toBe(2)
    expect(cli('audit', dir, '--sarif', '--json').status).toBe(2)
    expect(cli('audit', dir, '--baseline', join(dir, 'unknown')).status).toBe(2)
    expect(cli('audit', dir, '--fail-on', 'silent').status).toBe(2)
    expect(cli('check', dir).status).toBe(2)
    expect(cli('audit', dir, '--fail-on', 'error', '--fail-on=never').status).toBe(2)
    expect(cli('check', '--sarif').status).toBe(2)
  })
})

describe('portable reports', () => {
  it('produces readable instructions and encodes relative locations for SARIF', () => {
    const dir = tmp()
    write(join(dir, '中文 #1/SKILL.md'), 'private body')
    const report = auditManifest(createManifest(dir))
    const sarif = auditSarif(report)
    expect(sarif.runs[0]!.results[0]!.locations?.[0]?.physicalLocation.artifactLocation.uri)
      .toBe(encodeURIComponent('中文 #1') + '/SKILL.md')
    expect(auditText(report)).toContain('中文 #1/SKILL.md')
    expect(JSON.stringify(sarif)).not.toContain('private body')
  })
})
