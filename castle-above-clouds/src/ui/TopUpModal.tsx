import { CreditCard, Gem, Gift, History, Layers, Receipt, Sparkles, Ticket, WandSparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { TOPUP_PACKAGES, UTILITY_PACKS, computePackageGems } from '../domain/wallet'
import { usePrefs } from '../i18n/prefs'
import type { AuthSession } from '../services/repository'
import type { TopUpOrder, TopUpPackage, WalletLedgerEntry } from '../sql/types'
import { ErrorNote, Field } from './kit'

function isAllowedCheckoutUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' && (u.hostname === 'checkout.stripe.com' || u.hostname.endsWith('.stripe.com'))
  } catch {
    return false
  }
}

export function TopUpTabContent({
  session,
  repoMode,
  packages = TOPUP_PACKAGES,
  loading = false,
  onCreateCheckout,
  onOpenAuth,
  onOpenRefundPolicy,
}: {
  session: AuthSession | null
  repoMode: 'supabase' | 'local'
  packages?: TopUpPackage[]
  loading?: boolean
  onCreateCheckout: (packageId: string) => Promise<TopUpOrder>
  onOpenAuth: () => void
  onOpenRefundPolicy: () => void
}) {
  const { lang } = usePrefs()
  const isTh = lang === 'th'
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  const isFirst = !session?.profile.first_topup_claimed

  return (
    <div className="stack">
      <div className="notice notice--brass row-between">
        <span style={{ fontSize: 'var(--fs-sm)' }}>
          {isTh
            ? isFirst
              ? 'โปรเติมครั้งแรก: รับโบนัส Astral Gems เพิ่มทันทีเมื่อชำระผ่าน PromptPay QR หรือบัตรเครดิต'
              : 'รองรับ PromptPay QR และบัตรเครดิต/เดบิต (Stripe Thailand) เครดิตเข้าอัตโนมัติผ่าน Webhook'
            : isFirst
              ? 'First Top-Up Bonus active! Extra Astral Gems credited automatically via PromptPay QR or Card.'
              : 'PromptPay QR & Card supported via Stripe Thailand. Credits apply automatically via signed webhook.'}
        </span>
        <button type="button" className="btn btn--sm btn--ghost" onClick={onOpenRefundPolicy}>
          {isTh ? 'นโยบายคืนเงิน' : 'Refund policy'}
        </button>
      </div>

      {repoMode === 'local' ? (
        <span className="field__hint">
          {isTh
            ? 'โหมดออฟไลน์: การกดเติมเงินจะจำลองการยืนยัน Webhook และบันทึกในสมุดบัญชี (wallet_ledger) ทันทีโดยไม่มีค่าใช้จ่ายจริง'
            : 'Offline demo mode: clicking top-up simulates a signed webhook credit and ledger entry with no real charge.'}
        </span>
      ) : null}

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {successMsg ? <div className="notice notice--ok">{successMsg}</div> : null}

      {loading ? (
        <div className="empty-state" role="status">
          {isTh ? 'กำลังโหลดแพ็กเติมเงิน…' : 'Loading top-up packages…'}
        </div>
      ) : packages.length === 0 ? (
        <p>{isTh ? 'ยังไม่มีแพ็กเติมเงินที่เปิดขาย' : 'No top-up packages available'}</p>
      ) : null}
      <div className="gallery">
        {packages.map((pkg) => {
          const total = computePackageGems(pkg, isFirst)
          return (
            <article key={pkg.id} className="card">
              <div className="card__swatch">
                <span className="chip chip--sky">
                  <Gem size={11} aria-hidden="true" /> {pkg.badge ?? (isTh ? 'แพ็กเติม' : 'Pack')}
                </span>
                <strong className="num" style={{ fontSize: 'var(--fs-xl)' }}>
                  ฿{pkg.priceThb}
                </strong>
              </div>
              <div className="card__body">
                <h3 className="card__title">{isTh ? pkg.thaiLabel : pkg.label}</h3>
                <p className="card__text">
                  <strong>{total} Astral Gems</strong>
                  {pkg.bonusGems > 0 ? ` (+${pkg.bonusGems} ${isTh ? 'โบนัส' : 'bonus'})` : ''}
                  {isFirst && pkg.firstTopUpBonusGems > 0 ? (
                    <>
                      <br />
                      <span className="text-brass">
                        <Gift size={12} aria-hidden="true" /> +{pkg.firstTopUpBonusGems}{' '}
                        {isTh ? 'โบนัสเติมครั้งแรก' : 'first top-up bonus'}
                      </span>
                    </>
                  ) : null}
                </p>
                <button
                  type="button"
                  className="btn btn--primary btn--block"
                  disabled={busyId !== null}
                  onClick={async () => {
                    if (busyId !== null) return
                    if (!session) {
                      onOpenAuth()
                      return
                    }
                    setBusyId(pkg.id)
                    setError('')
                    setSuccessMsg('')
                    try {
                      const order = await onCreateCheckout(pkg.id)
                      if (order.checkout_url) {
                        if (!isAllowedCheckoutUrl(order.checkout_url)) {
                          throw new Error(isTh ? 'ลิงก์ชำระเงินไม่ปลอดภัย' : 'Untrusted checkout URL')
                        }
                        window.location.assign(order.checkout_url)
                      } else {
                        setSuccessMsg(
                          isTh
                            ? `เติมสำเร็จ +${order.gems_credited} Astral Gems (ออเดอร์ ${order.id.slice(0, 10)})`
                            : `Credited +${order.gems_credited} Astral Gems (Order ${order.id.slice(0, 10)})`,
                        )
                      }
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err))
                    } finally {
                      setBusyId(null)
                    }
                  }}
                >
                  <CreditCard size={15} aria-hidden="true" />
                  {busyId === pkg.id
                    ? isTh
                      ? 'กำลังเปิดชำระเงิน…'
                      : 'Processing…'
                    : isTh
                      ? `เติม ฿${pkg.priceThb}`
                      : `Top up ฿${pkg.priceThb}`}
                </button>
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}

export function UtilityPacksTabContent({
  session,
  onBuyPack,
  onOpenAuth,
}: {
  session: AuthSession | null
  onBuyPack: (packKey: string) => Promise<void>
  onOpenAuth: () => void
}) {
  const { lang } = usePrefs()
  const isTh = lang === 'th'
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState('')
  const gems = session?.profile.gems ?? 0

  return (
    <div className="stack">
      <div className="box row-between">
        <div className="row" style={{ gap: '1rem' }}>
          <span className="chip chip--sky">
            <WandSparkles size={13} aria-hidden="true" />{' '}
            {isTh ? `เครดิตคทา AI: ${session?.profile.ai_credits ?? 0}` : `AI Credits: ${session?.profile.ai_credits ?? 0}`}
          </span>
          <span className="chip">
            <Layers size={13} aria-hidden="true" />{' '}
            {isTh
              ? `สล็อตเกาะบนคลาวด์: ${session?.profile.max_world_slots ?? 2}`
              : `Cloud Island Slots: ${session?.profile.max_world_slots ?? 2}`}
          </span>
        </div>
        <span className="field__hint">
          {isTh ? 'ไม่ส่งผลต่อความได้เปรียบในโหมดแข่ง /arena และ /duel' : '100% non-pay-to-win in /arena & /duel'}
        </span>
      </div>

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="gallery">
        {UTILITY_PACKS.map((pack) => {
          const canAfford = gems >= pack.costGems
          return (
            <article key={pack.key} className="card">
              <div className="card__swatch">
                <span className="chip chip--sky">
                  {pack.grantsAiCredits ? <WandSparkles size={11} aria-hidden="true" /> : <Layers size={11} aria-hidden="true" />}
                  {pack.grantsAiCredits ? 'AI Magic' : 'Cloud Slots'}
                </span>
              </div>
              <div className="card__body">
                <h3 className="card__title">{isTh ? pack.thaiLabel : pack.label}</h3>
                <p className="card__text">{pack.description}</p>
                <button
                  type="button"
                  className={`btn btn--block ${canAfford && session ? 'btn--primary' : ''}`}
                  disabled={busyKey !== null || (Boolean(session) && !canAfford)}
                  onClick={async () => {
                    if (busyKey !== null) return
                    if (!session) {
                      onOpenAuth()
                      return
                    }
                    setBusyKey(pack.key)
                    setError('')
                    try {
                      await onBuyPack(pack.key)
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err))
                    } finally {
                      setBusyKey(null)
                    }
                  }}
                >
                  <Gem size={14} aria-hidden="true" />
                  {busyKey === pack.key
                    ? isTh
                      ? 'กำลังซื้อ…'
                      : 'Purchasing…'
                    : `${pack.costGems} Gems`}
                </button>
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}

export function WalletHistoryTabContent({
  session,
  onLoadHistory,
  onRedeemCode,
}: {
  session: AuthSession | null
  onLoadHistory: () => Promise<{ orders: TopUpOrder[]; ledger: WalletLedgerEntry[] }>
  onRedeemCode: (code: string) => Promise<{ gemsAwarded: number; stardustAwarded: number; aiCreditsAwarded: number }>
}) {
  const { lang } = usePrefs()
  const isTh = lang === 'th'
  const [code, setCode] = useState('')
  const [redeemBusy, setRedeemBusy] = useState(false)
  const [redeemMsg, setRedeemMsg] = useState('')
  const [error, setError] = useState('')
  const [orders, setOrders] = useState<TopUpOrder[]>([])
  const [ledger, setLedger] = useState<WalletLedgerEntry[]>([])

  useEffect(() => {
    if (!session) return
    let cancelled = false
    onLoadHistory()
      .then((res) => {
        if (!cancelled) {
          setOrders(res.orders)
          setLedger(res.ledger)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [session?.userId, onLoadHistory])

  return (
    <div className="stack">
      <form
        className="box stack-sm"
        onSubmit={async (e) => {
          e.preventDefault()
          if (redeemBusy || !session || !code.trim()) return
          setRedeemBusy(true)
          setError('')
          setRedeemMsg('')
          try {
            const res = await onRedeemCode(code.trim())
            setCode('')
            setRedeemMsg(
              isTh
                ? `แลกโค้ดสำเร็จ! +${res.gemsAwarded} Gems, +${res.stardustAwarded} ผงดาว, +${res.aiCreditsAwarded} AI Credits`
                : `Code redeemed! +${res.gemsAwarded} Gems, +${res.stardustAwarded} Stardust, +${res.aiCreditsAwarded} AI Credits`,
            )
            const fresh = await onLoadHistory()
            setOrders(fresh.orders)
            setLedger(fresh.ledger)
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err))
          } finally {
            setRedeemBusy(false)
          }
        }}
      >
        <Field label={isTh ? 'กรอกโค้ดแลกรางวัล (Promo Code)' : 'Redeem Promo Code'} hint={isTh ? 'ลองใช้โค้ด SKYLAUNCH' : 'Try SKYLAUNCH'}>
          {(id) => (
            <div className="field__row">
              <input
                id={id}
                className="input input--code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="SKYLAUNCH"
                maxLength={32}
              />
              <button type="submit" className="btn btn--primary" disabled={redeemBusy || !session || !code.trim()}>
                <Ticket size={15} aria-hidden="true" /> {isTh ? 'แลกโค้ด' : 'Redeem'}
              </button>
            </div>
          )}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {redeemMsg ? <div className="notice notice--ok">{redeemMsg}</div> : null}
      </form>

      <section className="stack-sm">
        <h3 className="section-label row" style={{ gap: '0.35rem' }}>
          <Receipt size={14} aria-hidden="true" /> {isTh ? `ประวัติคำสั่งเติมเงิน (${orders.length})` : `Top-Up Orders (${orders.length})`}
        </h3>
        {orders.length === 0 ? (
          <div className="empty-state">{isTh ? 'ยังไม่มีรายการเติมเงิน' : 'No top-up orders yet'}</div>
        ) : (
          <div className="list scroll-area" style={{ maxHeight: '11rem' }}>
            {orders.map((o) => (
              <div key={o.id} className="list-row">
                <div className="list-row__main">
                  <div className="list-row__title">
                    {o.package_id} · ฿{Math.round(o.amount_thb_satang / 100)}
                  </div>
                  <div className="list-row__meta mono">
                    {o.id.slice(0, 12)} · {o.provider}
                  </div>
                </div>
                <span className={`chip ${o.status === 'paid' ? 'chip--sky' : ''}`}>{o.status}</span>
                <strong className="num">+{o.gems_credited || o.gems_expected} 💎</strong>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="stack-sm">
        <h3 className="section-label row" style={{ gap: '0.35rem' }}>
          <History size={14} aria-hidden="true" /> {isTh ? `สมุดบัญชีธุรกรรม (${ledger.length})` : `Wallet Ledger (${ledger.length})`}
        </h3>
        {ledger.length === 0 ? (
          <div className="empty-state">{isTh ? 'ยังไม่มีรายการเคลื่อนไหว' : 'No ledger entries yet'}</div>
        ) : (
          <div className="list scroll-area" style={{ maxHeight: '13rem' }}>
            {ledger.map((e) => (
              <div key={String(e.id)} className="list-row">
                <div className="list-row__main">
                  <div className="list-row__title">{e.reason}</div>
                  <div className="list-row__meta mono">
                    {e.currency} · {isTh ? 'คงเหลือ' : 'bal'} {e.balance_after}
                  </div>
                </div>
                <strong className="num" style={{ color: e.delta >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                  {e.delta >= 0 ? `+${e.delta}` : e.delta}{' '}
                  {e.currency === 'gems' ? '💎' : e.currency === 'ai_credits' ? '🪄' : <Sparkles size={12} aria-hidden="true" />}
                </strong>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
