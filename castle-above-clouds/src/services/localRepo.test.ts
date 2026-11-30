import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { LocalRepository } from './localRepo'
import { createDbFromTemplate, readSnapshot } from '../sql/engine'

describe('LocalRepository (Auth, Publish, Visit, Guest Lanterns)', () => {
  it('runs the complete Phase 1 publish, visit, and guest lantern lifecycle', async () => {
    const repo = new LocalRepository()
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    // Seed showcase worlds exist immediately
    const seeded = await repo.listPublicWorlds('popular')
    expect(seeded.length).toBeGreaterThanOrEqual(2)

    // Sign up & publish a new world
    const session = await repo.signUpWithEmail('test@sky.dev', 'secret123', 'moon_builder', 'Moon Builder')
    expect(session.profile.username).toBe('moon_builder')

    const saved = await repo.saveWorld({
      slug: 'moon-palace',
      title: 'Moon Palace',
      snapshot: snap,
      actionLog: [],
      isPublic: true,
    })
    expect(saved.slug).toBe('moon-palace')

    // Fetch by slug & by @username
    const bySlug = await repo.getWorldBySlug('moon-palace')
    expect(bySlug?.id).toBe(saved.id)
    const byUser = await repo.getWorldByUsername('moon_builder')
    expect(byUser?.slug).toBe('moon-palace')

    // Sign out -> Guest visitor can visit and release a lantern without login
    await repo.signOut()
    await repo.incrementVisit(saved.id)
    const afterVisit = await repo.getWorldBySlug('moon-palace')
    expect(afterVisit?.visit_count).toBe(1)

    // Validation rejects empty or >140 char messages
    await expect(
      repo.releaseGuestLantern(saved.id, { authorName: 'Guest', message: '   ', color: 'cyan' }),
    ).rejects.toThrow()
    await expect(
      repo.releaseGuestLantern(saved.id, { authorName: 'Guest', message: 'a'.repeat(141), color: 'cyan' }),
    ).rejects.toThrow()

    const lantern = await repo.releaseGuestLantern(saved.id, {
      authorName: 'Namo',
      message: 'ปราสาทสวยมากครับ!',
      color: 'cyan',
    })
    expect(lantern.author_name).toBe('Namo')

    const list = await repo.listGuestLanterns(saved.id)
    expect(list).toHaveLength(1)

    // Guest cannot delete owner's lanterns
    await expect(repo.deleteGuestLantern(saved.id, lantern.id)).rejects.toThrow()

    // Owner signs back in and moderates lantern
    await repo.signInWithEmail('test@sky.dev', 'secret123')
    await repo.deleteGuestLantern(saved.id, lantern.id)
    expect(await repo.listGuestLanterns(saved.id)).toHaveLength(0)
  })
})
