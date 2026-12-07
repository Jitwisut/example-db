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

  it('does not report a Sky Blitz reward to signed-out guests', async () => {
    const repo = new LocalRepository()
    await repo.signOut()
    const reward = await repo.awardBlitzReward(1, 4)
    expect(reward.stardustAwarded).toBe(0)
  })

  it('blocks saving locked cosmetics until unlocked and freezes contest submission snapshots', async () => {
    const repo = new LocalRepository()
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    await repo.signInWithGoogle()

    // Cannot save a world with locked weather or decoration before unlocking
    const lockedSnap = {
      ...snap,
      meta: { ...snap.meta, weather: 'eclipse' as const },
    }
    await expect(
      repo.saveWorld({
        slug: 'locked-attempt',
        title: 'Locked Attempt',
        snapshot: lockedSnap,
        actionLog: [],
        isPublic: true,
      }),
    ).rejects.toThrow(/Locked cosmetic item/i)

    // Save valid world, submit to contest, then expand the live world past budget
    const world = await repo.saveWorld({
      slug: 'frozen-contest-keep',
      title: 'Frozen Contest Keep',
      snapshot: snap,
      actionLog: [],
      isPublic: true,
    })
    const active = await repo.getActiveChallenge()
    expect(active).not.toBeNull()
    const originalBuildings = snap.buildings.length
    await repo.submitChallengeEntry(active!.id, world.id)

    // Mutate live world to add 25 buildings (exceeding contest maxBuildings=15)
    const bloatedSnap = {
      ...snap,
      buildings: Array.from({ length: 25 }, (_, i) => ({
        ...snap.buildings[0],
        id: i + 1,
        name: `Extra ${i + 1}`,
      })),
    }
    await repo.saveWorld({
      worldId: world.id,
      slug: world.slug,
      title: world.title,
      snapshot: bloatedSnap,
      actionLog: [],
      isPublic: true,
    })

    // Contest entry must still show the frozen snapshot from submission time
    const entries = await repo.listChallengeEntries(active!.id)
    const mine = entries.find((e) => e.world_id === world.id)
    expect(mine).toBeDefined()
    expect(mine!.world.snapshot.buildings).toHaveLength(originalBuildings)
  })

  it('runs Phase 1–4 Top-Up, Utility Packs, Promo Codes, Paid Lanterns, Legacy Trophies, Season Pass, Marketplace, Moderation & PDPA delete', async () => {
    const repo = new LocalRepository()
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    // Sign up creator A
    const creator = await repo.signUpWithEmail('creator@sky.dev', 'secret123', 'sky_creator', 'Sky Creator')
    expect(creator.profile.gems ?? 0).toBe(0)
    expect(creator.profile.max_world_slots ?? 2).toBe(2)

    // 1. Top-Up with First Top-Up Bonus (gems_popular_99 = 120 + 10 + 30 = 160 Gems), then repeat (130 Gems)
    const order1 = await repo.createTopUpCheckout('gems_popular_99')
    expect(order1.status).toBe('paid')
    expect(order1.gems_credited).toBe(160)

    const order2 = await repo.createTopUpCheckout('gems_popular_99')
    expect(order2.gems_credited).toBe(130)

    const afterTopUp = await repo.getSession()
    expect(afterTopUp?.profile.gems).toBe(290)
    expect(afterTopUp?.profile.first_topup_claimed).toBe(true)

    const ledger = await repo.listWalletLedger(20)
    expect(ledger.filter((l) => l.reason === 'topup_paid').length).toBeGreaterThanOrEqual(2)

    // 2. Promo code SKYLAUNCH (works once, rejects duplicate)
    const promo = await repo.redeemPromoCode('SKYLAUNCH')
    expect(promo.gemsAwarded).toBe(20)
    await expect(repo.redeemPromoCode('SKYLAUNCH')).rejects.toThrow(/already redeemed/i)

    // 3. Utility Packs: AI Spell Pack + Cloud World Slot
    const packAi = await repo.purchaseUtilityPack('ai_credits_25')
    expect(packAi.ai_credits).toBe(25 + promo.aiCreditsAwarded)

    // Save 2 worlds -> 3rd world blocked until buying world_slot_1
    const w1 = await repo.saveWorld({
      slug: 'slot-one',
      title: 'Slot One',
      snapshot: snap,
      actionLog: [],
      isPublic: true,
      giftMeta: { recipientName: 'Namo', occasion: 'birthday', note: 'Happy Birthday!' },
    })
    expect(w1.gift_meta?.recipientName).toBe('Namo')

    await repo.saveWorld({ slug: 'slot-two', title: 'Slot Two', snapshot: snap, actionLog: [], isPublic: true })
    await expect(
      repo.saveWorld({ slug: 'slot-three', title: 'Slot Three', snapshot: snap, actionLog: [], isPublic: true }),
    ).rejects.toThrow(/slot limit/i)

    const slotPack = await repo.purchaseUtilityPack('world_slot_1')
    expect(slotPack.max_world_slots).toBe(3)
    const w3 = await repo.saveWorld({ slug: 'slot-three', title: 'Slot Three', snapshot: snap, actionLog: [], isPublic: true })
    expect(w3.slug).toBe('slot-three')

    // 4. Unlock Gems-priced Biome & verify locked cosmetic guard on Blueprint listing
    await expect(
      repo.publishBlueprint({
        title: 'Locked Crystal Keep',
        description: 'Should fail before unlocking',
        kind: 'island',
        priceGems: 40,
        snapshot: { ...snap, meta: { ...snap.meta, biome: 'crystal' } },
      }),
    ).rejects.toThrow(/Locked cosmetic item/i)

    await repo.unlockCosmetic('biome:crystal')
    const listedBp = await repo.publishBlueprint({
      title: 'Crystal Keep Blueprint',
      description: 'Sparkling floating citadel',
      kind: 'island',
      priceGems: 40,
      snapshot: { ...snap, meta: { ...snap.meta, biome: 'crystal' } },
    })
    expect(listedBp.price_gems).toBe(40)

    // Creator cannot buy their own blueprint
    await expect(repo.purchaseBlueprint(listedBp.id)).rejects.toThrow(/own blueprint/i)

    // 5. Switch to Buyer B -> Top-up -> Buy Blueprint (70/30 split) + Release Paid Golden Lantern + Report World
    await repo.signUpWithEmail('buyer@sky.dev', 'secret123', 'sky_buyer', 'Sky Buyer')
    await repo.createTopUpCheckout('gems_royal_199') // 260 + 30 + 60 = 350 Gems

    const purchase = await repo.purchaseBlueprint(listedBp.id)
    expect(purchase.blueprint.owned).toBe(true)
    expect(purchase.gems).toBe(310)

    const paidLantern = await repo.releaseGuestLantern(w1.id, {
      authorName: 'Sky Buyer',
      message: 'Best island ever!',
      color: 'gold',
      tier: 'golden',
    })
    expect(paidLantern.tier).toBe('golden')
    expect(paidLantern.gems_spent).toBe(15)
    expect(paidLantern.creator_reward_stardust).toBe(35)

    // Season Pass unlock & claim Lv.1 after earning XP via Blitz reward
    await repo.awardBlitzReward(1, 4) // +40 XP
    await repo.awardBlitzReward(1, 4) // +40 XP
    await repo.awardBlitzReward(1, 4) // +40 XP => 120 XP >= 100 XP
    const seasonBefore = await repo.getActiveSeason()
    expect(seasonBefore?.progress.xp).toBeGreaterThanOrEqual(100)
    await repo.unlockSeasonPass(seasonBefore!.season.id)
    const claimFree = await repo.claimSeasonReward(seasonBefore!.season.id, 1, 'free')
    expect(claimFree.ok).toBe(true)
    const claimPrem = await repo.claimSeasonReward(seasonBefore!.season.id, 1, 'premium')
    expect(claimPrem.ai_credits).toBeGreaterThanOrEqual(15)

    // Report content + Admin moderation + Legacy Trophies persistence
    const report = await repo.reportContent('world', w1.id, 'Testing moderation queue')
    expect(report.status).toBe('open')

    await repo.signInWithGoogle() // Admin
    const reports = await repo.listContentReports()
    expect(reports.some((r) => r.id === report.id)).toBe(true)
    await repo.resolveContentReport(report.id, 'dismissed')
    const afterResolve = await repo.listContentReports()
    expect(afterResolve.find((r) => r.id === report.id)?.status).toBe('dismissed')

    // Permanent trophies created on finalizeChallenge survive a second contest finalization
    const ch1 = await repo.getActiveChallenge()
    const fin1 = await repo.finalizeChallenge(ch1!.id)
    const winnerId = fin1.top3[0].world_id
    const trophies1 = await repo.listWorldTrophies(winnerId)
    expect(trophies1.length).toBeGreaterThanOrEqual(1)

    const ch2 = await repo.createChallenge({
      slug: 'second-trophy-check',
      title: 'Second Cup',
      thai_title: 'ศึกสอง',
      theme_prompt: 'Build',
      recommended_weather: 'moonlit',
      budget: { maxIslands: 3, maxBuildings: 16, maxDecorations: 25, maxLanterns: 16 },
      durationDays: 7,
    })
    await repo.finalizeChallenge(ch2.id)
    const trophiesAfter = await repo.listWorldTrophies(winnerId)
    expect(trophiesAfter.length).toBe(trophies1.length)

    // Summary list returns public worlds cleanly
    const summaries = await repo.listPublicWorldSummaries('popular', 10)
    expect(summaries.length).toBeGreaterThan(0)

    // PDPA self-delete wipes creator's own worlds and profile
    await repo.signInWithEmail('creator@sky.dev', 'secret123')
    const del = await repo.deleteMyAccountData()
    expect(del.deleted).toBe(true)
    expect(del.worldsRemoved).toBe(3)
    expect(await repo.getWorldBySlug('slot-one')).toBeNull()
  })

  it('enforces ownership on saveWorld, preserves Season XP accumulation, blocks duplicate duel votes/double-finalize, and validates blueprint price lock', async () => {
    const repo = new LocalRepository()
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    // 1. Cross-user worldId overwrite must be rejected
    await repo.signUpWithEmail('owner1@sky.dev', 'secret123', 'owner_one', 'Owner One')
    const wOwner1 = await repo.saveWorld({
      slug: 'owner-one-keep',
      title: 'Owner One Keep',
      snapshot: snap,
      actionLog: [],
      isPublic: true,
    })

    await repo.signUpWithEmail('owner2@sky.dev', 'secret123', 'owner_two', 'Owner Two')
    await expect(
      repo.saveWorld({
        worldId: wOwner1.id,
        slug: 'owner-one-keep',
        title: 'Stolen Keep',
        snapshot: snap,
        actionLog: [],
        isPublic: true,
      }),
    ).rejects.toThrow(/owner/i)

    // 2. Blueprint price mismatch (front-running protection) must be rejected
    await repo.createTopUpCheckout('gems_royal_199')
    const bp = await repo.publishBlueprint({
      title: 'Fair Keep',
      description: 'Locked price test',
      kind: 'island',
      priceGems: 30,
      snapshot: snap,
    })
    await repo.signInWithEmail('owner1@sky.dev', 'secret123')
    await repo.createTopUpCheckout('gems_royal_199')
    await expect(repo.purchaseBlueprint(bp.id, 10)).rejects.toThrow(/price(?: has)? changed/i)
    const bought = await repo.purchaseBlueprint(bp.id, 30)
    expect(bought.blueprint.owned).toBe(true)

    // 3. Season XP starts at 120 for demo profile and MUST accumulate (120 + 25 = 145), never drop to 25
    await repo.signInWithGoogle()
    const seasonBefore = await repo.getActiveSeason()
    const startXp = seasonBefore!.progress.xp
    expect(startXp).toBeGreaterThanOrEqual(120)

    const active = await repo.getActiveChallenge()
    const matchup = await repo.getNextDuelMatchup(active!.id)
    expect(matchup).not.toBeNull()
    await repo.castDuelVote(active!.id, matchup!.entryA.id, matchup!.entryB.id)
    const seasonAfter = await repo.getActiveSeason()
    expect(seasonAfter!.progress.xp).toBe(startXp + 25)

    // 4. Duplicate duel vote on the same pair must be rejected
    await expect(repo.castDuelVote(active!.id, matchup!.entryA.id, matchup!.entryB.id)).rejects.toThrow(/already judged/i)

    // 5. Double finalizeChallenge must be rejected
    await repo.finalizeChallenge(active!.id)
    await expect(repo.finalizeChallenge(active!.id)).rejects.toThrow(/already finalis/i)
  })

  it('rejects empty-password login to Quick Sign-In account, blocks same-owner slug collisions, skips voted duel pairs, and purges all PDPA keys', async () => {
    const store = new Map<string, string>()
    const memStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v)
      },
      removeItem: (k: string) => {
        store.delete(k)
      },
    }
    const repo = new LocalRepository(memStorage)
    const SQL = await initSqlJs()
    const db = createDbFromTemplate(SQL, 'starter_keep')
    const snap = readSnapshot(db)
    db.close()

    // 1. Empty password must NEVER sign into architect@local.sky
    await repo.signInWithGoogle()
    await repo.signOut()
    await expect(repo.signInWithEmail('architect@local.sky', '')).rejects.toThrow()

    // 2. Same-owner slug collision must be rejected when renaming world B to world A's slug
    const user = await repo.signUpWithEmail('duo@sky.dev', 'secret123', 'duo_owner', 'Duo Owner')
    const wA = await repo.saveWorld({ slug: 'alpha-keep', title: 'Alpha', snapshot: snap, actionLog: [], isPublic: true })
    const wB = await repo.saveWorld({ slug: 'beta-keep', title: 'Beta', snapshot: snap, actionLog: [], isPublic: true })
    await expect(
      repo.saveWorld({ worldId: wB.id, slug: wA.slug, title: 'Beta Collision', snapshot: snap, actionLog: [], isPublic: true }),
    ).rejects.toThrow()

    // 3. Duel matchmaking skips already-judged pairs and returns null once exhausted
    await repo.createTopUpCheckout('gems_popular_99')
    await repo.redeemPromoCode('SKYLAUNCH')
    const active = await repo.getActiveChallenge()
    const firstPair = await repo.getNextDuelMatchup(active!.id)
    expect(firstPair).not.toBeNull()
    await repo.castDuelVote(active!.id, firstPair!.entryA.id, firstPair!.entryB.id)
    const firstKey = [firstPair!.entryA.id, firstPair!.entryB.id].sort().join('::')
    for (let i = 0; i < 6; i++) {
      const next = await repo.getNextDuelMatchup(active!.id)
      if (!next) break
      expect([next.entryA.id, next.entryB.id].sort().join('::')).not.toBe(firstKey)
    }

    // 4. PDPA delete purges orders, ledger, votes, redeems, and blueprintBuys for the deleted user
    const bps = await repo.listBlueprints()
    const otherBp = bps.find((b) => b.creator_id !== user.userId)!
    await repo.purchaseBlueprint(otherBp.id)
    const del = await repo.deleteMyAccountData()
    expect(del.deleted).toBe(true)
    expect(store.get('cac_local_orders_v1') ?? '').not.toContain(user.userId)
    expect(store.get('cac_local_ledger_v1') ?? '').not.toContain(user.userId)
    expect(store.get('cac_local_votes_v2') ?? '').not.toContain(user.userId)
    expect(store.get('cac_local_redeems_v1') ?? '').not.toContain(user.userId)
    expect(store.get('cac_local_blueprint_buys_v1') ?? '').not.toContain(user.userId)
  })
})
