import { Flag, ShieldCheck, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { usePrefs } from '../i18n/prefs'
import type { ContentReportTarget } from '../sql/types'
import { ConfirmButton, ErrorNote, Field, Modal } from './kit'

export type LegalDocTab = 'privacy' | 'terms' | 'refund'

export function LegalModal({
  initialTab = 'privacy',
  onClose,
}: {
  initialTab?: LegalDocTab
  onClose: () => void
}) {
  const { lang } = usePrefs()
  const [tab, setTab] = useState<LegalDocTab>(initialTab)
  const isTh = lang === 'th'

  return (
    <Modal title={isTh ? 'นโยบายและข้อตกลงการใช้งาน' : 'Policies & Legal Terms'} wide onClose={onClose}>
      <div className="seg seg--block" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'privacy'} className="seg__item" onClick={() => setTab('privacy')}>
          {isTh ? 'ความเป็นส่วนตัว (PDPA)' : 'Privacy (PDPA)'}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'terms'} className="seg__item" onClick={() => setTab('terms')}>
          {isTh ? 'เงื่อนไขการใช้งาน' : 'Terms of Service'}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'refund'} className="seg__item" onClick={() => setTab('refund')}>
          {isTh ? 'นโยบายการคืนเงิน' : 'Refund Policy'}
        </button>
      </div>

      <div className="box stack scroll-area" style={{ maxHeight: '52vh', fontSize: 'var(--fs-sm)', lineHeight: 1.65 }}>
        {tab === 'privacy' ? (
          isTh ? (
            <>
              <h3 className="card__title">นโยบายคุ้มครองข้อมูลส่วนบุคคล (PDPA)</h3>
              <p>
                <strong>ข้อมูลที่เราเก็บ:</strong> อีเมลสำหรับยืนยันตัวตน, ชื่อผู้ใช้ (`@username`), ชื่อที่แสดง,
                ข้อมูลเกาะที่คุณเผยแพร่, ข้อความโคมอวยพร, ประวัติการโหวต, และบันทึกธุรกรรมกระเป๋าเงิน (`wallet_ledger`)
                โดยเรา <strong>ไม่เก็บหมายเลขบัตรเครดิตหรือรหัสผ่านธนาคาร</strong> (ประมวลผลผ่าน Stripe โดยตรง)
              </p>
              <p>
                <strong>การจัดเก็บในเบราว์เซอร์:</strong> ใช้ `localStorage` สำหรับบันทึกฉบับร่างและการตั้งค่าภาษา/เสียงเท่านั้น ไม่ใช้คุกกี้ติดตามโฆษณา
              </p>
              <p>
                <strong>สิทธิ์เจ้าของข้อมูล (PDPA):</strong> คุณสามารถขอลบข้อมูลบัญชี เกาะทั้งหมด และโคมอวยพรของคุณได้ทันทีผ่านปุ่ม "ลบบัญชีและข้อมูล" ในหน้าต่างบัญชีผู้ใช้
              </p>
            </>
          ) : (
            <>
              <h3 className="card__title">Privacy Policy (PDPA Compliant)</h3>
              <p>
                <strong>Data collected:</strong> Authentication email, `@username`, display name, published island snapshots,
                wish lantern messages, duel votes, and immutable wallet ledger records. We <strong>never store payment card numbers</strong> (handled directly by Stripe).
              </p>
              <p>
                <strong>Browser storage:</strong> `localStorage` is used solely for local island drafts and UI preferences (language, sound, accessibility). No advertising trackers are used.
              </p>
              <p>
                <strong>Your rights:</strong> You may permanently erase your profile, islands, and authored wish lanterns at any time via the Account dialog.
              </p>
            </>
          )
        ) : tab === 'terms' ? (
          isTh ? (
            <>
              <h3 className="card__title">เงื่อนไขการใช้งาน (Terms of Service)</h3>
              <p>
                1. ผู้เล่นต้องไม่เผยแพร่เนื้อหาหยาบคาย ละเมิดสิทธิ์ หรือสแปมในชื่อเกาะ ชื่อกิลด์ ข้อความโคมอวยพร หรือ Link-in-Bio ผู้ดูแลมีสิทธิ์ซ่อนหรือลบเนื้อหาที่ผิดกฎทันที
              </p>
              <p>
                2. ระบบแข่งขัน (`/arena`, `/duel`, `/blitz`) ยึดความยุติธรรมเท่าเทียมกัน ห้ามใช้สคริปต์ปั๊มโหวตหรือสร้างหลายบัญชีเพื่อปั่นเรตติ้ง (Elo)
              </p>
              <p>
                3. เหรียญ **Astral Gems** และ **Stardust** เป็นหน่วยดิจิทัลสำหรับใช้งานภายใน Castle Above Clouds เท่านั้น ไม่สามารถแลกเปลี่ยนหรือขายต่อเป็นเงินสดนอกระบบได้
              </p>
            </>
          ) : (
            <>
              <h3 className="card__title">Terms of Service</h3>
              <p>
                1. Players must not publish abusive, unlawful, or spam content in island titles, guild names, wish lanterns, or 3D Link-in-Bio pins. Moderators may hide or remove violating content.
              </p>
              <p>
                2. Competitive modes (`/arena`, `/duel`, `/blitz`) are strictly non-pay-to-win. Automated voting, Sybil Elo manipulation, or exploit abuse will result in account suspension.
              </p>
              <p>
                3. **Astral Gems** and **Stardust** are in-app virtual currencies usable only within Castle Above Clouds and hold no cash redemption value outside the platform.
              </p>
            </>
          )
        ) : isTh ? (
          <>
            <h3 className="card__title">นโยบายการเติมเงินและการคืนเงิน (Refund Policy)</h3>
            <p>
              1. การเติม **Astral Gems** จะเข้าบัญชีอัตโนมัติเมื่อ Payment Gateway ยืนยันการชำระเงินผ่าน Webhook เท่านั้น
            </p>
            <p>
              2. กรณีชำระเงินซ้ำโดยระบบขัดข้อง หรือยังไม่ได้ใช้ Astral Gems จากคำสั่งซื้อนั้น สามารถแจ้งขอคืนเงินได้ภายใน 7 วันพร้อมหมายเลขออเดอร์ (`order_id`) ในแท็บประวัติธุรกรรม
            </p>
            <p>
              3. เมื่อมีการคืนเงินหรือปฏิเสธยอดชำระ (Chargeback) ระบบจะหักคืนจำนวน Gems ตามคำสั่งซื้อนั้นและบันทึกใน `wallet_ledger` อัตโนมัติ
            </p>
          </>
        ) : (
          <>
            <h3 className="card__title">Top-Up & Refund Policy</h3>
            <p>
              1. **Astral Gems** are credited automatically once Stripe confirms settlement via signed server webhook.
            </p>
            <p>
              2. Duplicate charges or unused Gem packages may be refunded within 7 days by providing the `order_id` from your Transaction History tab.
            </p>
            <p>
              3. Refunded or charged-back orders automatically reverse the credited Gems in `wallet_ledger`.
            </p>
          </>
        )}
      </div>
    </Modal>
  )
}

export function ReportContentModal({
  targetType,
  targetId,
  targetLabel,
  onClose,
  onSubmit,
}: {
  targetType: ContentReportTarget
  targetId: string
  targetLabel: string
  onClose: () => void
  onSubmit: (reason: string) => Promise<void>
}) {
  const { lang } = usePrefs()
  const isTh = lang === 'th'
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  return (
    <Modal title={isTh ? 'แจ้งรายงานเนื้อหาไม่เหมาะสม' : 'Report content'} onClose={onClose}>
      <p className="modal__lead">
        {isTh ? `กำลังรายงาน: ${targetLabel}` : `Reporting: ${targetLabel}`}
      </p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (reason.trim().length < 3) return
          setBusy(true)
          setError('')
          try {
            await onSubmit(reason.trim())
            onClose()
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <div className="row">
          {(isTh
            ? ['ข้อความไม่เหมาะสม / หยาบคาย', 'สแปมหรือโฆษณา', 'ลิงก์หลอกลวง / อันตราย']
            : ['Inappropriate / offensive content', 'Spam or advertising', 'Suspicious / unsafe link']
          ).map((preset) => (
            <button key={preset} type="button" className="btn btn--sm" onClick={() => setReason(preset)}>
              {preset}
            </button>
          ))}
        </div>
        <Field label={isTh ? 'รายละเอียดเพิ่มเติม' : 'Reason'} hint={`${targetType}:${targetId.slice(0, 10)}`}>
          {(id) => (
            <textarea
              id={id}
              className="textarea"
              rows={3}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
          )}
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <button type="submit" className="btn btn--danger btn--block" disabled={busy || reason.trim().length < 3}>
          <Flag size={15} aria-hidden="true" /> {busy ? (isTh ? 'กำลังส่ง…' : 'Sending…') : isTh ? 'ส่งรายงานให้ผู้ดูแล' : 'Submit report'}
        </button>
      </form>
    </Modal>
  )
}

export function DeleteAccountSection({ onDelete }: { onDelete: () => Promise<void> }) {
  const { lang } = usePrefs()
  const isTh = lang === 'th'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  return (
    <div className="box stack-sm" style={{ borderColor: 'rgba(255, 110, 110, 0.25)' }}>
      <div className="row" style={{ gap: '0.4rem' }}>
        <ShieldCheck size={15} aria-hidden="true" />
        <strong style={{ fontSize: 'var(--fs-sm)' }}>
          {isTh ? 'สิทธิ์ความเป็นส่วนตัว (PDPA)' : 'Data & Privacy (PDPA)'}
        </strong>
      </div>
      <p className="field__hint" style={{ margin: 0 }}>
        {isTh
          ? 'คุณสามารถลบโปรไฟล์ เกาะที่เผยแพร่ และโคมอวยพรทั้งหมดของคุณออกจากระบบอย่างถาวรได้'
          : 'Permanently delete your profile, published islands, and authored wish lanterns from our servers.'}
      </p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <ConfirmButton
        className="btn btn--sm btn--danger"
        ariaLabel={isTh ? 'ลบบัญชีและข้อมูลทั้งหมด' : 'Delete account and data'}
        confirmText={isTh ? 'กดอีกครั้งเพื่อยืนยันการลบถาวร' : 'Click again to permanently delete'}
        onConfirm={async () => {
          setBusy(true)
          setError('')
          try {
            await onDelete()
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <Trash2 size={14} aria-hidden="true" /> {busy ? (isTh ? 'กำลังลบ…' : 'Deleting…') : isTh ? 'ลบบัญชีและข้อมูล' : 'Delete account data'}
      </ConfirmButton>
    </div>
  )
}
