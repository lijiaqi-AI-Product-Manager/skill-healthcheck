#!/usr/bin/env node
import { lstatSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { runCheck, scanAndRecord, type CheckOptions } from './check.js'
import { createManifest, dialects } from './manifest.js'
import type { Dialect } from './frontmatter.js'
import { parseManifest, auditManifest, auditFailed, thresholds } from './audit.js'
import { auditHtml } from './audit-html.js'
import { auditSarif, auditText } from './audit-report.js'
import { nowMs } from './env.js'
import { isLang, setLang, t } from './i18n.js'
import type { JournalEvent } from './journal.js'
import { c, checkJson, renderCheck, renderDetails, renderInventory, renderJournal, renderWhy } from './report.js'
import { catalogTimeline, loadSessions } from './sessions.js'
import { isSafeGitUrl, matchRepoSkills, parseSourceSpec, redactUrl, resolveProvenance, SOURCES_FILE, UpstreamChecker, type SourcesFile } from './upstream.js'
import { explainWhy, why } from './why.js'

async function main(argv: string[]): Promise<number> {
  const { values, positionals, tokens } = parseArgs({
    args: argv,
    allowPositionals: true, tokens: true,
    options: {
      portable: { type: 'boolean' },
      dialect: { type: 'string' },
      baseline: { type: 'string' },
      'fail-on': { type: 'string' },
      'new-only': { type: 'boolean' },
      'sarif-prefix': { type: 'string' },
      html: { type: 'boolean' },
      sarif: { type: 'boolean' },
      all: { type: 'boolean' },
      json: { type: 'boolean' },
      offline: { type: 'boolean' },
      'local-only': { type: 'boolean' },
      'no-sessions': { type: 'boolean' },
      since: { type: 'string' },
      platform: { type: 'string' },
      profile: { type: 'string' },
      cwd: { type: 'string' },
      name: { type: 'string' },
      repo: { type: 'string' },
      force: { type: 'boolean' },
      lang: { type: 'string' },
      explain: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  })
  if (values.lang !== undefined && !isLang(values.lang)) {
    setLang()
    throw new UsageError(t('cli.unknownLang', values.lang))
  }
  setLang(values.lang)
  if (values.help) {
    console.log(t('cli.help'))
    return 0
  }
  if (values.version) {
    console.log(readVersion())
    return 0
  }
  // npm only warns about engines. Say it in one line instead of an ESM SyntaxError from a
  // runtime that lacks zstd (Node < 22.15) or other APIs the checks rely on.
  if (!nodeSupported()) {
    console.error(t('cli.nodeOld', process.versions.node))
    return 2
  }
  const seen = new Set<string>()
  for (const token of tokens) {
    if (token.kind !== 'option') continue
    if (seen.has(token.name)) throw new UsageError(t('cli.repeated', token.name))
    seen.add(token.name)
  }
  const platform = values.platform
  if (values.profile !== undefined && (!values.profile || /[\\/\x00-\x1f]/.test(values.profile) || ['.', '..'].includes(values.profile))) {
    throw new UsageError(t('cli.badProfile'))
  }
  if (platform !== undefined && platform !== 'dsh' && platform !== 'generic') throw new UsageError(t('cli.unknownPlatform', platform))
  const options: CheckOptions = {
    cwd: values.cwd,
    platform,
    profile: values.profile,
    offline: values.offline,
    localOnly: values['local-only'],
    sessions: !values['no-sessions'] && !values['local-only'],
  }
  const since = values.since ? parseDate(values.since) : undefined
  const [command = 'check', ...rest] = positionals

  if (values['local-only'] && (!['check', 'ls'].includes(command) || values.explain)) throw new UsageError(t('cli.localUsage'))
  if (['check', 'ls', 'log', 'record'].includes(command) && rest.length) throw new UsageError(t('cli.extra'))
  if (values.cwd !== undefined && !values.cwd.trim()) throw new UsageError(t('cli.extra'))
  const prefix = values['sarif-prefix']
  if (prefix !== undefined && (!values.sarif || /[\\:\x00-\x1f\x7f]/.test(prefix) ||
      prefix.split('/').some(p => !p || p === '.' || p === '..'))) throw new UsageError(t('cli.auditUsage'))
  const auditFlags = values.baseline !== undefined || values['fail-on'] !== undefined || values['new-only'] || values.sarif || values.html
  if (command === 'snapshot' || command === 'audit') {
    const dialect = (values.dialect ?? 'codex') as Dialect
    const threshold = (values['fail-on'] ?? 'error') as typeof thresholds[number]
    if (rest.length !== 1 || !rest[0]?.trim() || !dialects.includes(dialect) || !thresholds.includes(threshold)
        || (command === 'snapshot' && auditFlags) || (values['new-only'] && !values.baseline)
        || ([values.sarif, values.json, values.html].filter(Boolean).length > 1) || (values.baseline !== undefined && !values.baseline.trim())
        || values.platform || values.profile || values.explain || values.repo || values.force || values.name || values.since) {
      throw new UsageError(t('cli.auditUsage'))
    }
    const root = resolve(values.cwd ?? '.', rest[0])
    let baseline
    if (values.baseline) {
      try {
        const file = resolve(values.cwd ?? '.', values.baseline)
        const info = lstatSync(file)
        if (!info.isFile() || info.size > 16 * 1024 * 1024) throw new Error()
        baseline = parseManifest(readFileSync(file, 'utf8'))
        if (baseline.dialect !== dialect || Boolean(baseline.portable) !== Boolean(values.portable)) throw new Error()
      } catch {
        throw new UsageError(t('cli.badBaseline'))
      }
    }
    const manifest = createManifest(root, dialect, values.portable)
    if (command === 'snapshot') {
      console.log(JSON.stringify(manifest, null, 2))
      return 0
    }
    const report = auditManifest(manifest, baseline)
    const failed = auditFailed(report, threshold, values['new-only'])
    console.log(values.html ? auditHtml(report, threshold, values['new-only'])
      : values.sarif ? JSON.stringify(auditSarif(report, prefix), null, 2)
      : values.json ? JSON.stringify({ ...report, threshold, failed, newOnly: Boolean(values['new-only']) }, null, 2) : auditText(report))
    return failed ? 1 : 0
  }
  if (values.portable || auditFlags || values.dialect !== undefined) throw new UsageError(t('cli.auditUsage'))

  switch (command) {
    case 'check': {
      const result = await runCheck({ ...options, explain: values.explain, onProgress: values.json ? undefined : progress })
      if (values.json) console.log(JSON.stringify(checkJson(result), null, 2))
      else {
        console.log(renderCheck(result, { all: values.all }))
        if (values.all) console.log(`\n${renderDetails(result)}`)
        if (result.newEvents.some((e) => e.kind === 'baseline')) console.log(c.dim(t('r.recordingStarted', result.newEvents.length)))
      }
      const bad =
        !result.platform.host.ok ||
        result.verdicts.some((v) => v.state === 'broken') ||
        result.orphanFindings.some((f) => f.severity === 'critical' || f.severity === 'high') ||
        result.pluginFindings.some((f) => f.severity === 'critical')
      return bad ? 1 : 0
    }
    case 'ls': {
      const { store, platform: info, inventory } = scanAndRecord(options)
      // Skills the model was shown that don't exist on disk come from plugins (runtime providers).
      const sessions = options.sessions === false ? [] : loadSessions(info.sessionSources, store)
      const onDisk = new Set([...inventory.active, ...inventory.shadowed].map((s) => s.skill.name))
      const latest = sessions.flatMap((s) => s.catalogs).sort((a, b) => b.t - a.t)[0]
      const runtime = (latest?.entries ?? []).map((e) => e.name).filter((n) => !onDisk.has(n))
      if (values.json) {
        console.log(
          JSON.stringify(
            {
              active: inventory.active.map((s) => ({ name: s.skill.name, source: s.root.source, file: s.file })),
              shadowed: inventory.shadowed.map((s) => ({ name: s.skill.name, file: s.file, by: s.shadowedBy?.file })),
              dropped: inventory.dropped.map((d) => ({ file: d.file, reason: d.parse.ok ? '' : d.parse.reason })),
              nested: inventory.nested.map((n) => ({ dir: n.dir, found: n.found })),
              runtime,
            },
            null,
            2,
          ),
        )
      } else console.log(renderInventory(inventory, runtime, { all: values.all }))
      return 0
    }
    case 'log': {
      const { store } = scanAndRecord(options)
      let events: JournalEvent[] = store.readJournal()
      if (since !== undefined) events = events.filter((e) => e.t >= since)
      if (values.name) events = events.filter((e) => e.name === values.name)
      if (!values.all) events = events.filter((e) => e.kind !== 'baseline' || events.length < 40)
      console.log(values.json ? JSON.stringify(events, null, 2) : renderJournal(events))
      return 0
    }
    case 'why': {
      const symptom = rest.join(' ').trim() || undefined
      if (!symptom && since === undefined) throw new UsageError(t('cli.whyUsage'))
      const { store, platform: info, inventory } = scanAndRecord(options)
      const sessions = options.sessions === false ? [] : loadSessions(info.sessionSources, store)
      const result = why({ symptom, since, inventory, journal: store.readJournal(), store, sessions, timeline: catalogTimeline(sessions) })
      if (values.explain && !values.offline) {
        progress(t('progress.explain', 1))
        await explainWhy(result, true, store)
        progress('')
      }
      console.log(values.json ? JSON.stringify(result, null, 2) : renderWhy(result, symptom))
      return 0
    }
    case 'adopt': {
      if (values.repo) return adoptRepo(values.repo, options, values.force === true)
      const [name, spec] = rest
      if (!name || !spec) throw new UsageError(t('cli.adoptUsage'))
      const parsed = parseSourceSpec(spec)
      if (!parsed || !isSafeGitUrl(parsed.url)) throw new UsageError(t('cli.badSource', redactUrl(spec)))
      const { store, inventory } = scanAndRecord(options)
      if (!inventory.active.some((s) => s.skill.name === name)) throw new UsageError(t('cli.noSuchSkill', name))
      const sources = store.readJsonFile<SourcesFile>(SOURCES_FILE) ?? {}
      sources[name] = { ...parsed, adoptedAt: nowMs() }
      store.writeJsonFile(SOURCES_FILE, sources)
      console.log(t('cli.adopted', name, `${redactUrl(parsed.url)}${parsed.subpath ? `#${parsed.subpath}` : ''}${parsed.ref ? `@${parsed.ref}` : ''}`))
      return 0
    }
    case 'record': {
      const { newEvents, store } = scanAndRecord(options)
      if (store.writeError) throw new Error(store.writeError)
      if (values.json) console.log(JSON.stringify(newEvents))
      return 0
    }
    default:
      throw new UsageError(`${t('cli.unknownCommand', command)}\n\n${t('cli.help')}`)
  }
}

async function adoptRepo(spec: string, options: CheckOptions, force: boolean): Promise<number> {
  const parsed = parseSourceSpec(spec)
  if (!parsed || !isSafeGitUrl(parsed.url)) throw new UsageError(t('cli.badSource', redactUrl(spec)))
  const { store, platform, inventory } = scanAndRecord(options)
  const sources = store.readJsonFile<SourcesFile>(SOURCES_FILE) ?? {}
  // Only skills we can't already trace, unless --force.
  const candidates = []
  for (const s of inventory.active) {
    if (s.root.bundled) continue
    if (!force && (sources[s.skill.name] || (await resolveProvenance(s, platform, {})).kind === 'git')) continue
    candidates.push(s)
  }
  if (candidates.length === 0) {
    console.log(t('cli.nothingToAdopt'))
    return 0
  }
  const checker = new UpstreamChecker(store, { offline: options.offline, onFetch: (url) => progress(t('cli.fetching', url)) })
  const result = await matchRepoSkills(checker, parsed, candidates)
  progress('')
  if (!result.ok) {
    const r = result.result
    throw new UsageError(t('cli.repoUnreadable', 'detail' in r ? r.detail : r.state))
  }
  for (const m of result.matches) {
    sources[m.skill.skill.name] = { url: parsed.url, subpath: m.subpath, ref: parsed.ref, adoptedAt: nowMs() }
    const how = m.by === 'name' ? t('cli.byName') : t('cli.byContent', Math.round(m.score * 100))
    console.log(`${t('cli.adopted', m.skill.skill.name.padEnd(24), m.subpath || '/')}  ${c.dim(how)}`)
  }
  if (result.matches.length) store.writeJsonFile(SOURCES_FILE, sources)
  console.log(c.dim(t('cli.adoptSummary', result.repoSkills, result.matches.length, candidates.length - result.matches.length)))
  if (result.truncated) console.log(c.dim(t('cli.repoTruncated')))
  return 0
}

/** One rewritable status line on stderr; silent when stderr isn't a terminal. */
function progress(text: string) {
  if (!process.stderr.isTTY) return
  process.stderr.write(`\r\x1b[2K${text ? c.dim(text) : ''}`)
}

class UsageError extends Error {}

function parseDate(s: string): number {
  const time = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00` : s)
  if (Number.isNaN(time)) throw new UsageError(t('cli.badDate', s))
  return time
}

/** Minimum supported runtime; keep in sync with package.json "engines". */
const MIN_NODE = [22, 19] as const

function nodeSupported(): boolean {
  const [major = 0, minor = 0] = process.versions.node.split('.').map((n) => Number.parseInt(n, 10))
  return major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1])
}

function readVersion(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  try {
    return JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8')).version
  } catch {
    return 'unknown'
  }
}

main(process.argv.slice(2)).then(
  // Large JSON reports can outlive a single pipe buffer.
  (code) => { process.exitCode = code },
  (error) => {
    if (error instanceof UsageError || (error as { code?: string })?.code?.startsWith?.('ERR_PARSE_ARGS')) {
      console.error(error.message)
      process.exit(2)
    }
    // Not a usage problem: the tool itself failed. A separate code lets CI tell the two apart.
    console.error(error)
    process.exit(3)
  },
)
