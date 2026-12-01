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

  it('runs the complete Phase 2 Shared Sky, Build-Off, Blind 1v1 Duel, Stardust Shop, and Admin lifecycle', async () => {
    const repo = new LocalRepository()
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    // 16 rich castles seeded on Shared Sky
    const skyWorlds = await repo.listSharedSkyWorlds(30)
    expect(skyWorlds.length).toBeGreaterThanOrEqual(16)
    expect(skyWorlds[0].elo_rating).toBeGreaterThanOrEqual(skyWorlds[1].elo_rating)

    // Sign in with 1-click Dev Admin account (starts with 120 Stardust)
    const session = await repo.signInWithGoogle()
    expect(session.profile.stardust).toBe(120)
    expect(session.profile.is_admin).toBe(true)

    // Save & submit castle into Active Weekly Build-Off (+50 Stardust)
    const active = await repo.getActiveChallenge()
    expect(active).not.toBeNull()

    const myWorld = await repo.saveWorld({
      slug: 'aurora-challenger',
      title: 'Aurora Challenger',
      snapshot: snap,
      actionLog: [],
      isPublic: true,
    })
    const { entry, stardustAwarded } = await repo.submitChallengeEntry(active!.id, myWorld.id)
    expect(entry.world_id).toBe(myWorld.id)
    expect(stardustAwarded).toBe(50)

    // Get Blind 1v1 Duel matchup — must NEVER include user's own castle!
    const matchup = await repo.getNextDuelMatchup(active!.id)
    expect(matchup).not.toBeNull()
    expect(matchup!.entryA.owner_id).not.toBe(session.userId)
    expect(matchup!.entryB.owner_id).not.toBe(session.userId)

    // Cast vote -> Elo updates & +15 Stardust awarded
    const voteRes = await repo.castDuelVote(active!.id, matchup!.entryA.id, matchup!.entryB.id)
    expect(voteRes.winnerEloAfter).toBeGreaterThan(voteRes.winnerEloBefore)
    expect(voteRes.loserEloAfter).toBeLessThan(voteRes.loserEloBefore)
    expect(voteRes.stardustAwarded).toBe(15)
    expect(voteRes.newStardustBalance).toBe(185) // 120 + 50 + 15

    // Unlock a Rare cosmetic (60 Stardust) -> balance becomes 125
    const unlocked = await repo.unlockCosmetic('decor:floating_obelisk')
    expect(unlocked.stardust).toBe(125)
    expect(unlocked.unlocked_items).toContain('decor:floating_obelisk')

    // Admin creates a new challenge and finalizes the current one
    const created = await repo.createChallenge({
      slug: 'storm-fortress-week-2',
      title: 'Stormwatch Fortress',
      thai_title: 'ป้อมปราการฝ่าพายุ',
      theme_prompt: 'สร้างป้อมปราการฝ่าพายุ',
      recommended_weather: 'storm',
      budget: { maxIslands: 3, maxBuildings: 16, maxDecorations: 22, maxLanterns: 16 },
      durationDays: 7,
    })
    expect(created.status).toBe('active')

    const fin = await repo.finalizeChallenge(active!.id)
    expect(fin.challenge.status).toBe('completed')
    expect(fin.top3).toHaveLength(3)
  })

  it('runs Phase 3 Sky Bridges, Sky Guilds (max 5 cap), and Sky Blitz Stardust rewards', async () => {
    const repo = new LocalRepository()
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    // Pre-seeded Sky Bridges & Guilds exist immediately on /sky
    const seededBridges = await repo.listSkyBridges()
    const seededGuilds = await repo.listSkyGuilds()
    expect(seededBridges.length).toBeGreaterThanOrEqual(3)
    expect(seededGuilds.length).toBeGreaterThanOrEqual(2)

    const session = await repo.signInWithGoogle()
    const myWorld = await repo.saveWorld({
      slug: 'guild-citadel',
      title: 'Guild Citadel',
      snapshot: snap,
      actionLog: [],
      isPublic: true,
    })

    // Request, accept, and remove a Sky Bridge
    const skyWorlds = await repo.listSharedSkyWorlds(20)
    const targetWorld = skyWorlds.find((w) => w.id !== myWorld.id)!
    const bridge = await repo.requestSkyBridge(myWorld.id, targetWorld.id, 'sky_ferry')
    expect(bridge.status).toBe('pending')

    const accepted = await repo.respondSkyBridge(bridge.id, true)
    expect(accepted.status).toBe('accepted')

    await repo.removeSkyBridge(bridge.id)
    expect((await repo.listSkyBridges()).some((b) => b.id === bridge.id)).toBe(false)

    // Join existing guild, leave, and create own guild
    const guild = seededGuilds[0]
    const joined = await repo.joinSkyGuild(guild.id, myWorld.id)
    expect(joined.member_world_ids).toContain(myWorld.id)

    await repo.leaveSkyGuild(guild.id, myWorld.id)
    const createdGuild = await repo.createSkyGuild({
      name: 'Cloud Alchemists',
      emblem: '⚡',
      crestColor: '#c08cff',
      worldId: myWorld.id,
    })
    expect(createdGuild.members).toHaveLength(1)
    expect(createdGuild.members[0].role).toBe('leader')

    // Sky Blitz 1st place reward adds +80 Stardust
    const reward = await repo.awardBlitzReward(1, 4)
    expect(reward.stardustAwarded).toBe(80)
    expect(reward.newBalance).toBe(session.profile.stardust + 80)
  })
})
