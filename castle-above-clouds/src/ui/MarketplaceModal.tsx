import { Check, Download, Gem, Lock, Plus, Store } from 'lucide-react'
import { useState } from 'react'
import { findLockedCosmeticsInSnapshot } from '../domain/cosmetics'
import { computeBlueprintRevenueSplit } from '../domain/wallet'
import { usePrefs } from '../i18n/prefs'
import type { AuthSession, PublishBlueprintInput } from '../services/repository'
import type { BlueprintItem, WorldSnapshot } from '../sql/types'
import { ErrorNote, Field, Modal } from './kit'

export function MarketplaceModal({
  session,
  blueprints,
  currentSnapshot,
  currentWorldId,
  canSell = true,
  onClose,
  onPublishBlueprint,
  onPurchaseBlueprint,
  onLoadBlueprint,
  onOpenTopUp,
  onOpenAuth,
}: {
  session: AuthSession | null
  blueprints: BlueprintItem[]
  currentSnapshot: WorldSnapshot | null
  currentWorldId?: string | null
  canSell?: boolean
  onClose: () => void
  onPublishBlueprint: (input: PublishBlueprintInput) => Promise<void>
  onPurchaseBlueprint: (blueprintId: string, expectedPriceGems?: number) => Promise<BlueprintItem>
  onLoadBlueprint: (bp: BlueprintItem) => Promise<void>
  onOpenTopUp: () => void
  onOpenAuth: () => void
}) {
  const { lang } = usePrefs()
  const isTh = lang === 'th'
  const [tab, setTab] = useState<'browse' | 'sell'>('browse')
  const [title, setTitle] = useState(currentSnapshot?.meta.title ? `${currentSnapshot.meta.title} Blueprint` : 'My Castle Blueprint')
  const [description, setDescription] = useState('')
  const [priceText, setPriceText] = useState('30')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const gems = session?.profile.gems ?? 0
  const unlockedItems = session?.profile.unlocked_items ?? []
  const parsedPrice = Number(priceText)
  const priceGems = Number.isFinite(parsedPrice) ? Math.max(5, Math.min(2000, Math.round(parsedPrice))) : 30
  const split = computeBlueprintRevenueSplit(priceGems)

  return (
    <Modal title={isTh ? 'ตลาดแบบแปลนเกาะ (Creator Blueprints)' : 'Creator Blueprint Marketplace'} eyebrow="70% Creator Share" wide onClose={onClose}>
      <div className="row-between">
        <div className="seg" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'browse'} className="seg__item" onClick={() => setTab('browse')}>
            {isTh ? `สำรวจแบบแปลน (${blueprints.length})` : `Browse (${blueprints.length})`}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'sell'} className="seg__item" onClick={() => setTab('sell')}>
            {isTh ? 'ลงขายแบบแปลนของฉัน' : 'Sell My Blueprint'}
          </button>
        </div>
        <span className="chip chip--sky">
          <Gem size={13} aria-hidden="true" /> {gems} Gems
        </span>
      </div>

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      {tab === 'browse' ? (
        <div className="gallery scroll-area">
          {blueprints.map((bp) => {
            const canAfford = gems >= bp.price_gems
            const bCount = bp.building_count ?? bp.snapshot?.buildings?.length ?? 0
            const dCount = bp.decoration_count ?? bp.snapshot?.decorations?.length ?? 0
            const missingCosmetics = bp.snapshot ? findLockedCosmeticsInSnapshot(bp.snapshot, unlockedItems) : []
            return (
              <article key={bp.id} className={`card ${bp.owned ? 'is-owned' : ''}`}>
                <div className="card__swatch">
                  <span className="chip chip--brass">
                    <Store size={11} aria-hidden="true" /> @{bp.creator_username}
                  </span>
                  <span className="chip">{bp.sales_count} {isTh ? 'ขายแล้ว' : 'sold'}</span>
                </div>
                <div className="card__body">
                  <h3 className="card__title">{bp.title}</h3>
                  <p className="card__text">
                    {bp.description || (isTh ? 'แบบแปลนเกาะ 3D พร้อมต่อเติมได้ทันที' : 'Ready-to-customize 3D castle blueprint')}
                    <br />
                    <span className="field__hint">
                      {bCount} {isTh ? 'อาคาร' : 'buildings'} · {dCount} {isTh ? 'ของตกแต่ง' : 'decor'}
                    </span>
                    {missingCosmetics.length > 0 ? (
                      <>
                        <br />
                        <span className="field__hint" style={{ color: 'var(--brass-2)' }}>
                          <Lock size={11} aria-hidden="true" />{' '}
                          {isTh
                            ? `ต้องปลดล็อกเพิ่มเพื่อบันทึก: ${missingCosmetics.map((c) => c.thaiLabel).join(', ')}`
                            : `Requires unlocking to save: ${missingCosmetics.map((c) => c.label).join(', ')}`}
                        </span>
                      </>
                    ) : null}
                  </p>
                  {bp.owned ? (
                    <button
                      type="button"
                      className="btn btn--block"
                      style={{ color: 'var(--ok)' }}
                      disabled={busyId !== null}
                      onClick={async () => {
                        if (busyId !== null) return
                        setBusyId(`load-${bp.id}`)
                        setError('')
                        try {
                          await onLoadBlueprint(bp)
                          onClose()
                        } catch (err) {
                          setError(err instanceof Error ? err.message : String(err))
                        } finally {
                          setBusyId(null)
                        }
                      }}
                    >
                      <Download size={14} aria-hidden="true" />{' '}
                      {busyId === `load-${bp.id}`
                        ? isTh
                          ? 'กำลังโหลด…'
                          : 'Loading…'
                        : isTh
                          ? 'เปิดใช้งานในโหมดสร้าง'
                          : 'Load into Builder'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={`btn btn--block ${canAfford && session ? 'btn--primary' : ''}`}
                      disabled={busyId !== null}
                      onClick={async () => {
                        if (busyId !== null) return
                        if (!session) {
                          onClose()
                          onOpenAuth()
                          return
                        }
                        if (!canAfford) {
                          onOpenTopUp()
                          return
                        }
                        setBusyId(bp.id)
                        setError('')
                        try {
                          const purchased = await onPurchaseBlueprint(bp.id, bp.price_gems)
                          await onLoadBlueprint(purchased)
                          onClose()
                        } catch (err) {
                          setError(err instanceof Error ? err.message : String(err))
                        } finally {
                          setBusyId(null)
                        }
                      }}
                    >
                      <Gem size={14} aria-hidden="true" />
                      {busyId === bp.id
                        ? isTh
                          ? 'กำลังซื้อ…'
                          : 'Buying…'
                        : isTh
                          ? `ซื้อแบบแปลน (${bp.price_gems} Gems)`
                          : `Buy (${bp.price_gems} Gems)`}
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <form
          className="box stack"
          onSubmit={async (e) => {
            e.preventDefault()
            if (busyId !== null) return
            if (!session) {
              onClose()
              onOpenAuth()
              return
            }
            if (!canSell || !currentSnapshot) return
            setBusyId('publish')
            setError('')
            try {
              await onPublishBlueprint({
                title: title.trim(),
                description: description.trim(),
                kind: 'island',
                sourceWorldId: currentWorldId ?? null,
                snapshot: currentSnapshot,
                priceGems,
              })
              setTab('browse')
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err))
            } finally {
              setBusyId(null)
            }
          }}
        >
          {!canSell || !currentSnapshot ? (
            <div className="notice notice--brass">
              {isTh
                ? 'คุณสามารถลงขายแบบแปลนได้เฉพาะเกาะของตัวเองในโหมดสร้าง (/build) เท่านั้น'
                : 'You can only list your own island from Build mode (/build).'}
            </div>
          ) : null}
          <p className="field__hint" style={{ margin: 0 }}>
            {isTh
              ? 'นำเกาะที่คุณกำลังสร้างอยู่ในตอนนี้มาลงขายเป็นแบบแปลน คุณจะได้รับส่วนแบ่ง 70% เป็น Gems ทุกครั้งที่มีผู้เล่นซื้อไปใช้ต่อ'
              : 'List your current castle snapshot as a blueprint. You earn 70% of every sale in Astral Gems.'}
          </p>
          <Field label={isTh ? 'ชื่อแบบแปลน' : 'Blueprint title'}>
            {(id) => <input id={id} className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} required />}
          </Field>
          <Field label={isTh ? 'คำอธิบายจุดเด่น' : 'Description'}>
            {(id) => <textarea id={id} className="textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={240} />}
          </Field>
          <Field
            label={isTh ? 'ราคา (Astral Gems)' : 'Price (Astral Gems)'}
            hint={
              isTh
                ? `คุณจะได้รับ +${split.creatorShare} Gems ต่อการขาย (70%) · ค่าแพลตฟอร์ม ${split.platformFee} Gems`
                : `You earn +${split.creatorShare} Gems per sale (70%) · platform fee ${split.platformFee} Gems`
            }
          >
            {(id) => (
              <input
                id={id}
                className="input num"
                type="number"
                min={5}
                max={2000}
                value={priceText}
                onChange={(e) => setPriceText(e.target.value)}
                onBlur={() => setPriceText(String(priceGems))}
              />
            )}
          </Field>
          <button type="submit" className="btn btn--primary" style={{ alignSelf: 'flex-start' }} disabled={busyId !== null || !canSell || !currentSnapshot}>
            <Plus size={15} aria-hidden="true" /> {busyId === 'publish' ? (isTh ? 'กำลังเผยแพร่…' : 'Publishing…') : isTh ? 'ลงขายแบบแปลน' : 'Publish Blueprint'}
          </button>
          {session && ((session.profile.creator_credits ?? 0) > 0 || (session.profile.creator_stardust_earned ?? 0) > 0) ? (
            <span className="field__hint" style={{ color: 'var(--ok)' }}>
              <Check size={13} aria-hidden="true" />{' '}
              {isTh
                ? `รายได้สะสมผู้สร้าง: ${session.profile.creator_credits ?? 0} Gems${(session.profile.creator_stardust_earned ?? 0) > 0 ? ` · ${session.profile.creator_stardust_earned} ผงดาว` : ''}`
                : `Creator earnings: ${session.profile.creator_credits ?? 0} Gems${(session.profile.creator_stardust_earned ?? 0) > 0 ? ` · ${session.profile.creator_stardust_earned} Stardust` : ''}`}
            </span>
          ) : null}
        </form>
      )}
    </Modal>
  )
}
