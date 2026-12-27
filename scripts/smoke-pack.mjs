// Exercise the two packed products together. Use the npm CLI that launched this
// script, so paths containing spaces and npm.cmd work without a shell.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const dir = resolve(process.argv[2] ?? 'release')
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const root = mkdtempSync(join(tmpdir(), 'skill-healthcheck-smoke-'))
const node = (...argv) => execFileSync(process.execPath, argv, { cwd: root, encoding: 'utf8', timeout: 120000 })
try {
  writeFileSync(join(root, 'package.json'), '{"private":true,"type":"module"}')
  const args = ['install', '--omit=optional', '--ignore-scripts', '--prefer-offline', '--no-audit', '--no-fund',
    ...['skill-healthcheck', 'dsh-skill-healthcheck'].map(name => join(dir, name + '-' + version + '.tgz'))]
  if (process.env.npm_execpath) node(process.env.npm_execpath, ...args)
  else execFileSync('npm', args, { cwd: root, timeout: 120000 })

  const bin = join(root, 'node_modules/skill-healthcheck/dist/cli.js')
  assert.equal(node(bin, '--version').trim().split(/\s+/).at(-1), version)
  const demo = join(root, 'skills', 'example')
  mkdirSync(demo, { recursive: true })
  writeFileSync(join(demo, 'SKILL.md'), '---\nname: example\ndescription: Demonstration\n---\nRead this.\n')
  const initial = node(bin, 'snapshot', 'skills')
  assert.equal(JSON.parse(initial).items.length, 1)
  assert.ok(!initial.includes('Demonstration'))
  writeFileSync(join(root, 'before.json'), initial)
  const result = JSON.parse(node(bin, 'audit', 'skills', '--baseline', 'before.json', '--json'))
  assert.equal(result.failed, false)
  assert.equal(result.count, 1)
  assert.deepEqual(result.findings, [])
  mkdirSync(join(demo, 'references'))
  writeFileSync(join(demo, 'references', 'terms.md'), 'private-test-body')
  const html = node(bin, 'audit', 'skills', '--baseline', 'before.json', '--html')
  assert.ok(html.includes('resource-added') && !html.includes('private-test-body') && !html.includes('<script'))
  const sarif = JSON.parse(node(bin, 'audit', 'skills', '--baseline', 'before.json', '--sarif', '--sarif-prefix', 'skills'))
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'skills/example/references/terms.md')
  assert.equal(JSON.parse(node(bin, 'audit', 'skills', '--portable', '--json')).failed, false)
  const plugin = node('--input-type=module', '-e',
    "import { name, apply } from 'dsh-skill-healthcheck'; import { auditManifest } from 'skill-healthcheck'; console.log(name, typeof apply, typeof auditManifest)")
  assert.equal(plugin.trim(), 'skill-healthcheck function function')
  console.log('Both packages installed, CLI and exports passed:', version)
} finally {
  rmSync(root, { recursive: true, force: true })
}
