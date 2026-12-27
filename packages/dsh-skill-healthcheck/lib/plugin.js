import { lstatSync } from 'node:fs'
import { join } from 'node:path'
// The dsh plugin body, written against the core library passed in, so it can be tested
// without a dsh runtime. index.js wires it to the published skill-healthcheck package.
//
// What it does inside dsh:
//   - records a snapshot when the host starts, so the journal has no gaps while dsh runs;
//   - records again (debounced) whenever dsh reports that the skill catalog changed;
//   - registers /skill-healthcheck for the chat: `check` (default), `why <symptom>`, `log`, `ls`.
// It never modifies skills and never upgrades anything.

const DEBOUNCE_MS = 2000
const USAGE = 'Usage: /skill-healthcheck [local | audit [codex|claude-code] | why <symptom> | log | ls]'

/**
 * @param {typeof import('skill-healthcheck')} core
 */
export function createPlugin(core) {
  const name = 'skill-healthcheck'
  /** No required services: recording works in every profile, the command only where commands exist. */
  const inject = []

  /**
   * @param {any} ctx cordis context
   * @param {{ localOnly?: boolean, explain?: boolean, offline?: boolean, lang?: 'zh' | 'en' }} [config]
   */
  function apply(ctx, config = {}) {
    core.setColor(false)
    core.setLang(config.lang)
    const logger = typeof ctx.logger === 'function' ? ctx.logger(name) : ctx.logger
    let lastCwd = process.cwd()

    let disposed = false
    const recordNow = (cwd = lastCwd) => {
      if (disposed || config.localOnly) return
      try {
        const { store } = core.scanAndRecord({ platform: 'dsh', cwd })
        if (store.writeError) logger?.warn?.('skill-healthcheck: ' + store.writeError)
      } catch (error) {
        logger?.warn?.(`skill-healthcheck: recording failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    // Boot snapshot, off the startup path.
    const bootTimer = config.localOnly ? undefined : setTimeout(() => recordNow(), 0)
    let changeTimer
    ctx.on('skills/change', () => {
      if (disposed || config.localOnly) return
      clearTimeout(changeTimer)
      changeTimer = setTimeout(() => recordNow(), DEBOUNCE_MS)
    })
    ctx.effect(function* () {
      yield () => {
        disposed = true
        clearTimeout(bootTimer)
        clearTimeout(changeTimer)
      }
    }, 'skill-healthcheck timers')

    ctx.inject(['commands'], (sub) => {
      sub.effect(function* () {
        yield sub.commands.register({
          definitionId: 'dsh-skill-healthcheck',
          name: 'skill-healthcheck',
          description: core.t('plugin.command'),
          input: { hint: 'local | audit [codex|claude-code] | why <symptom> | log | ls' },
          handler: (invocation) => handle(ctx, invocation, config, (cwd) => (lastCwd = cwd)),
        })
      }, 'skill-healthcheck command')
    })
  }

  async function handle(ctx, invocation, config, remember) {
    const cancelled = { kind: 'error', text: core.t('plugin.cancelled') }
    if (invocation.signal?.aborted) return cancelled
    const audit = /^audit(?:\s|$)/.test(String(invocation.rawInput ?? '').trim())
    const cwd = await workingDirectory(ctx, invocation, audit)
    if (!cwd) return { kind: 'error', text: core.t('plugin.auditRoot') }
    if (invocation.signal?.aborted) return cancelled
    remember(cwd)
    const input = String(invocation.rawInput ?? '').trim()
    const [sub = 'check', ...rest] = input.split(/\s+/).filter(Boolean)
    if (['local', 'check', 'ls', 'log'].includes(sub) && rest.length) return { kind: 'error', text: USAGE }
    const localOnly = config.localOnly === true || sub === 'local'
    if (localOnly && !['ls', 'check', 'local', 'audit'].includes(sub)) return { kind: 'error', text: core.t('plugin.localOnly') }
    const options = { platform: 'dsh', cwd, localOnly, offline: localOnly || config.offline === true, explain: !localOnly && config.explain === true }
    try {
      switch (sub) {
        case 'audit': {
          const [dialect = 'codex'] = rest
          if (rest.length > 1 || !['codex', 'claude-code'].includes(dialect)) return { kind: 'error', text: USAGE }
          const folder = dialect === 'codex' ? '.agents' : '.claude'
          if (!lstatSync(join(cwd, folder)).isDirectory()) throw new Error()
          const manifest = core.createManifest(join(cwd, folder, 'skills'), dialect)
          return ok(core.auditText(core.auditManifest(manifest)))
        }
        case 'local':
        case 'check': {
          const result = await core.runCheck(options)
          return invocation.signal?.aborted ? cancelled : ok(core.renderCheck(result))
        }
        case 'why': {
          const symptom = rest.join(' ')
          if (!symptom) return { kind: 'error', text: USAGE }
          const { store, platform, inventory } = core.scanAndRecord(options)
          const sessions = core.loadSessions(platform.sessionSources, store)
          const result = core.why({ symptom, inventory, journal: store.readJournal(), store, sessions, timeline: core.catalogTimeline(sessions) })
          if (options.explain && !options.offline) await core.explainWhy(result, true, store)
          if (invocation.signal?.aborted) return cancelled
          return ok(core.renderWhy(result, symptom))
        }
        case 'log': {
          const { store } = core.scanAndRecord(options)
          return ok(core.renderJournal(store.readJournal().filter((e) => e.kind !== 'baseline').slice(-30)))
        }
        case 'ls': {
          const { inventory } = core.scanAndRecord(options)
          return ok(core.renderInventory(inventory))
        }
        default:
          return { kind: 'error', text: USAGE }
      }
    } catch (error) {
      if (invocation.signal?.aborted) return cancelled
      if (audit) return { kind: 'error', text: core.t('plugin.auditRoot') }
      return { kind: 'error', text: `skill-healthcheck failed: ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  return { name, inject, apply }
}

/** The session's working directory when dsh exposes it, else the host's. */
async function workingDirectory(ctx, invocation, strict) {
  const service = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : undefined
  if (service && invocation.agent) {
    try {
      return await service.ensure(invocation.agent, invocation.signal)
    } catch {
      if (strict) return undefined
    }
  }
  return strict && invocation.agent ? undefined : process.cwd()
}

/** Monospace block: the report is column-aligned. */
function ok(text) {
  const fence = '`'.repeat(Math.max(3, ...Array.from(text.matchAll(/`+/g), match => match[0].length + 1)))
  return { kind: 'success', text: fence + 'text\n' + text + '\n' + fence }
}
