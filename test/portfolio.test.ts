import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { auditManifest, createManifest, parseManifest, auditSarif, auditText, auditHtml } from '../src/index.js'
import { tmp, write, skillMd } from './helpers.js'

const skill = (name = 'demo') => skillMd({ name, description: 'Example workflow' })

describe('single skill audit', () => {
  it('catches edits to a top-level scripts folder', () => {
    const root = tmp()
    write(join(root, 'SKILL.md'), skill())
    write(join(root, 'scripts/bin/main'), 'first')
    const old = createManifest(root)
    write(join(root, 'scripts/bin/main'), 'other')
    expect(auditManifest(createManifest(root), old).findings).toContainEqual(
      expect.objectContaining({ code: 'script-changed', script: 'bin/main' }))
  })

  it('keeps shared scripts out of unrelated dsh flat files', () => {
    const root = tmp()
    write(join(root, 'one.md'), skill())
    write(join(root, 'scripts/bin/main'), 'first')
    expect(createManifest(root, 'dsh').items[0]?.scripts).toEqual([])
  })
})

it('reviews bundled files without leaking their contents or alarming legacy users', () => {
  const root = tmp()
  write(join(root, 'demo/SKILL.md'), skill())
  const ref = join(root, 'demo/references/setup.md')
  write(ref, 'untouched')
  const before = parseManifest(JSON.stringify(createManifest(root)))
  write(ref, 'sensitive material')
  write(join(root, 'demo/agents/openai.yaml'), 'policy: {}')
  const now = createManifest(root)
  const changes = auditManifest(now, before)
  expect(changes.changed).toBe(1)
  expect(changes.findings.map(f => f.code)).toEqual(['resource-added', 'resource-changed'])
  expect(auditText(changes)).toContain('references/setup.md')
  expect(JSON.stringify(now)).not.toContain('sensitive material')
  expect(auditManifest(before, now).findings.map(f => f.code)).toContain('resource-removed')
  delete before.items[0]!.resources
  expect(auditManifest(now, before).untrackedResources).toBe(1)
  expect(auditHtml(auditManifest(now, before))).toContain('可信快照')
  expect(auditManifest(now, before).findings).toEqual([])
})

it('checks local resource links, excluding examples and external URLs', () => {
  const root = tmp()
  const put = (body: string) => write(join(root, 'demo/SKILL.md'), skillMd({ name: 'demo', description: 'links' }, body))
  put('[guide](./references/my%20guide.md#topic) [site](https://example.org) `[x](scripts/test)`')
  expect(auditManifest(createManifest(root)).findings[0]).toMatchObject({ code: 'missing-reference', level: 'warning' })
  write(join(root, 'demo/references/my guide.md'), 'guide')
  expect(auditManifest(createManifest(root)).findings).toEqual([])
})

it.each([
  ['policy: { allow_implicit_invocation: false }', 'manual-only'],
  ['policy: { allow_implicit_invocation: "false" }', 'invalid-policy'],
  ['policy: [', 'invalid-policy'],
])('reviews Codex invocation settings %s', (config, code) => {
  const root = tmp()
  write(join(root, 'demo/SKILL.md'), skill())
  write(join(root, 'demo/agents/openai.yaml'), config)
  expect(createManifest(root).items[0]?.diagnostics).toEqual([code])
  expect(createManifest(root, 'claude-code').items[0]?.diagnostics).not.toContain(code)
})

it('separates strict portable checks from permissive host defaults', () => {
  const root = tmp()
  write(join(root, 'wrong/SKILL.md'), skill())
  const normal = createManifest(root)
  const strict = createManifest(root, 'codex', true)
  expect(normal.items[0]!.diagnostics).toEqual([])
  expect(strict.items[0]!.diagnostics).toContain('folder-mismatch')
  expect(() => auditManifest(normal, strict)).toThrow()
  expect(parseManifest(JSON.stringify(strict))).toEqual(strict)
})

it('brings new errors to the front without mutating findings', () => {
  const root = tmp()
  const before = createManifest(root)
  write(join(root, 'a/SKILL.md'), skill())
  write(join(root, 'b/SKILL.md'), 'bad')
  const report = auditManifest(createManifest(root), before)
  expect(auditText(report).split('\n')[2]).toContain('missing-frontmatter')
  expect(report.findings[0]?.code).toBe('skill-added')
})

it('locates edits in the repository rather than the scanned subfolder', () => {
  const root = tmp()
  write(join(root, 'demo/SKILL.md'), skill())
  const old = createManifest(root)
  write(join(root, 'demo/scripts/run #1.sh'), 'test')
  const r = auditManifest(createManifest(root), old)
  expect(auditSarif(r, '.agents/skills').runs[0]!.results[0]!.locations![0]!.physicalLocation.artifactLocation.uri)
    .toBe('.agents/skills/demo/scripts/run%20%231.sh')
  expect(() => auditSarif(r, '../bad')).toThrow()
})

it('indexes repeated SARIF rules exactly once', () => {
  const root = tmp()
  for (const name of ['x', 'y']) write(join(root, name, 'SKILL.md'), 'bad')
  const run = auditSarif(auditManifest(createManifest(root))).runs[0]!
  expect(run.tool.driver.rules).toHaveLength(1)
  expect(run.results.map(r => r.ruleIndex)).toEqual([0, 0])
})

it('credits a repaired file but never a deleted file', () => {
  const root = tmp()
  write(join(root, 'demo/SKILL.md'), 'missing')
  const old = createManifest(root)
  expect(auditManifest(createManifest(tmp()), old).resolved).toEqual([])
  write(join(root, 'demo/SKILL.md'), skill())
  expect(auditManifest(createManifest(root), old).findings).toEqual([])
  expect(auditManifest(createManifest(root), old).resolved).toEqual([{ file: 'demo/SKILL.md', code: 'missing-frontmatter' }])
})

it('renders a local report and escapes all file paths', () => {
  const report = auditManifest(createManifest(tmp()))
  report.findings[0]!.file = '<script>name</script>'
  const html = auditHtml(report)
  expect(html).toContain('&lt;script&gt;')
  expect(html).not.toContain('<script>')
  expect(html).toContain('default-src')
  expect(html).toContain('需要处理')
  expect(html).toContain('阻断门槛 错误')
  expect(auditHtml(report, 'never')).toContain('不阻断')
})

it('labels the metric visualization without relying on color', () => {
  const root = tmp()
  write(join(root, 'demo/SKILL.md'), skill())
  const html = auditHtml(auditManifest(createManifest(root)))
  expect(html).toContain('<dd>0</dd>')
  expect(html).not.toContain('NaN')
  expect(html).toContain('Copyright (c) 2025 Hugeicons')
})

it('offers only meaningful filters in the script-free view', () => {
  const html = auditHtml(auditManifest(createManifest(tmp())))
  expect(html).toContain('id="error"')
  expect(html).not.toContain('id="warning"')
  expect(html).toContain('name="filter" checked')
  expect(html).toContain('@media print')
})

it('shows resolved issues only when compared and escaped', () => {
  const old = createManifest(tmp())
  const r = auditManifest(old, old)
  r.resolved = [{ file: '<old>', code: 'missing-frontmatter' }]
  const html = auditHtml(r)
  expect(html).toContain('&lt;old&gt;')
  expect(html).toContain('<details>')
  expect(auditHtml(auditManifest(old))).not.toContain('<details>')
})

it('rejects visually misleading baselines before any comparison', () => {
  const root = tmp()
  write(join(root, 'demo/SKILL.md'), skill())
  const doc = createManifest(root)
  for (const file of ['bad\u202e/SKILL.md', '\ud800/SKILL.md']) {
    doc.items[0]!.file = file
    expect(() => parseManifest(JSON.stringify(doc))).toThrow()
  }
  doc.items[0]!.file = 'demo/SKILL.md'
  doc.items[0]!.diagnostics = ['hidden', 'hidden']
  expect(() => parseManifest(JSON.stringify(doc))).toThrow()
})

it('assigns nested scripts to exactly one owner and compares binary resources', () => {
  const root = tmp()
  write(join(root, 'a/SKILL.md'), skill('a'))
  write(join(root, 'a/scripts/b/SKILL.md'), skill('b'))
  write(join(root, 'a/scripts/b/scripts/test'), 'x')
  write(join(root, 'a/assets/data'), 'one\r\ntwo')
  const old = createManifest(root)
  expect(old.items.filter(s => s.scripts.some(x => x.file.endsWith('test')))).toHaveLength(1)
  write(join(root, 'a/assets/data'), 'one\ntwo')
  expect(auditManifest(createManifest(root), old).findings[0]?.code).toBe('resource-changed')
})
