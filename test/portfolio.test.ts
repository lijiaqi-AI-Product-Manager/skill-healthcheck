import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { auditManifest, createManifest, parseManifest, auditSarif, auditText } from '../src/index.js'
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
