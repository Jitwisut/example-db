/**
 * Shared UI building blocks. Every screen uses these so the same job always
 * looks and behaves the same way.
 */
import {
  Check,
  CircleAlert,
  Crown,
  Feather,
  Flame,
  Flower2,
  Lock,
  Moon,
  Sparkle,
  Sparkles,
  Swords,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import {
  type ButtonHTMLAttributes,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { usePrefs } from '../i18n/prefs'

/* ----------------------------------------------------------------------- */
/* Icon button: always labelled, tooltip on hover/focus                    */
/* ----------------------------------------------------------------------- */

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string
  icon: LucideIcon
  pressed?: boolean
  tipSide?: 'top' | 'left' | 'bottom'
  size?: 'md' | 'sm'
  ghost?: boolean
  badge?: number | null
}

export function IconButton({
  label,
  icon: Icon,
  pressed,
  tipSide = 'top',
  size = 'md',
  ghost,
  badge,
  className = '',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      data-tip={label}
      data-tip-side={tipSide === 'top' ? undefined : tipSide}
      className={`icon-btn ${size === 'sm' ? 'icon-btn--sm' : ''} ${ghost ? 'icon-btn--ghost' : ''} ${className}`}
      {...rest}
    >
      <Icon size={size === 'sm' ? 16 : 18} aria-hidden="true" />
      {badge ? <span className="count-badge">{badge}</span> : null}
    </button>
  )
}

/* ----------------------------------------------------------------------- */
/* Modal dialog                                                            */
/* ----------------------------------------------------------------------- */

interface ModalProps {
  title: ReactNode
  eyebrow?: ReactNode
  wide?: boolean
  onClose: () => void
  children: ReactNode
  /** Render without the dim backdrop (used when the 3D scene must stay visible) */
  clear?: boolean
  closeLabel?: string
}

export function Modal({ title, eyebrow, wide, onClose, children, clear, closeLabel }: ModalProps) {
  const { t } = usePrefs()
  const titleId = useId()
  const cardRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const card = cardRef.current
    // Focus the first form control, otherwise the dialog itself
    const first = card?.querySelector<HTMLElement>('input, select, textarea, [data-autofocus]')
    ;(first ?? card)?.focus({ preventScroll: true })

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key === 'Tab' && card) {
        const nodes = Array.from(
          card.querySelectorAll<HTMLElement>(
            'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((n) => n.offsetParent !== null)
        if (nodes.length === 0) return
        const firstNode = nodes[0]
        const lastNode = nodes[nodes.length - 1]
        if (e.shiftKey && document.activeElement === firstNode) {
          e.preventDefault()
          lastNode.focus()
        } else if (!e.shiftKey && document.activeElement === lastNode) {
          e.preventDefault()
          firstNode.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [])

  return (
    <div
      className={`modal-backdrop ${clear ? 'modal-backdrop--clear' : ''}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={cardRef}
        className={`modal panel ${wide ? 'modal--wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="panel-head">
          <div className="grow">
            {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
            <h2 id={titleId} className="modal__title">
              {title}
            </h2>
          </div>
          <IconButton label={closeLabel ?? t('common.close')} icon={X} ghost onClick={onClose} tipSide="left" />
        </div>
        {children}
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------------- */
/* Panel header used by drawers, inspector and floating cards              */
/* ----------------------------------------------------------------------- */

export function PanelHead({
  title,
  eyebrow,
  icon,
  onClose,
  titleId,
}: {
  title: ReactNode
  eyebrow?: ReactNode
  icon?: ReactNode
  onClose?: () => void
  titleId?: string
}) {
  const { t } = usePrefs()
  return (
    <div className="panel-head">
      <div className="row grow" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        {icon}
        <div className="grow">
          {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
          <h3 id={titleId} className="panel-title">
            {title}
          </h3>
        </div>
      </div>
      {onClose ? <IconButton label={t('common.close')} icon={X} ghost size="sm" onClick={onClose} tipSide="left" /> : null}
    </div>
  )
}

/* ----------------------------------------------------------------------- */
/* Colour swatches                                                         */
/* ----------------------------------------------------------------------- */

export interface SwatchOption {
  id: string
  hex: string
  name: string
  locked?: boolean
}

export function Swatches({
  options,
  value,
  onChange,
  onLocked,
  label,
  lockedHint,
}: {
  options: SwatchOption[]
  value: string
  onChange: (id: string) => void
  onLocked?: () => void
  label: string
  lockedHint?: string
}) {
  const current = options.find((o) => o.id === value)
  return (
    <div className="stack-sm">
      <div className="row-between">
        <span className="field__label">{label}</span>
        {current ? <span className="swatch-caption">{current.name}</span> : null}
      </div>
      <div className="swatches" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            className={`swatch ${o.locked ? 'is-locked' : ''}`}
            style={{ '--c': o.hex } as React.CSSProperties}
            aria-pressed={value === o.id}
            aria-label={o.locked && lockedHint ? `${o.name} — ${lockedHint}` : o.name}
            data-tip={o.locked && lockedHint ? `${o.name} · ${lockedHint}` : o.name}
            onClick={() => (o.locked ? onLocked?.() : onChange(o.id))}
          >
            {value === o.id ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : null}
            {o.locked ? (
              <span className="swatch__lock" aria-hidden="true">
                <Lock size={9} />
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------------- */
/* Switch                                                                  */
/* ----------------------------------------------------------------------- */

export function Switch({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  hint?: string
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="switch" onClick={() => onChange(!checked)}>
      <span className="switch__text">
        <span>{label}</span>
        {hint ? <span className="switch__hint">{hint}</span> : null}
      </span>
      <span className="switch__track" aria-hidden="true" />
    </button>
  )
}

/* ----------------------------------------------------------------------- */
/* Two-step confirm for destructive actions                                */
/* ----------------------------------------------------------------------- */

export function ConfirmButton({
  onConfirm,
  children,
  className = 'btn btn--danger',
  confirmText,
  disabled,
  ariaLabel,
}: {
  onConfirm: () => void
  children: ReactNode
  className?: string
  confirmText?: string
  disabled?: boolean
  ariaLabel?: string
}) {
  const { t } = usePrefs()
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const id = setTimeout(() => setArmed(false), 3200)
    return () => clearTimeout(id)
  }, [armed])
  return (
    <button
      type="button"
      className={`${className} ${armed ? 'is-armed' : ''}`}
      disabled={disabled}
      aria-label={ariaLabel ? (armed ? `${ariaLabel} — ${confirmText || t('common.confirmDelete')}` : ariaLabel) : undefined}
      data-tip={ariaLabel ? (armed ? confirmText || t('common.confirmDelete') : ariaLabel) : undefined}
      aria-live="polite"
      onClick={() => {
        if (armed) {
          setArmed(false)
          onConfirm()
        } else {
          setArmed(true)
        }
      }}
    >
      {armed ? (
        <>
          <CircleAlert size={15} aria-hidden="true" /> {confirmText ?? t('common.confirmDelete')}
        </>
      ) : (
        children
      )}
    </button>
  )
}

/* ----------------------------------------------------------------------- */
/* Small display helpers                                                   */
/* ----------------------------------------------------------------------- */

export function Stardust({ amount, size = 14 }: { amount: number | string; size?: number }) {
  return (
    <span className="stardust">
      <Sparkles size={size} aria-hidden="true" />
      {amount}
    </span>
  )
}

/** Rank shown as text first; crown icon added for the top three */
export function Rank({ n }: { n: number }) {
  const top = n >= 1 && n <= 3
  return (
    <span className={`rank ${top ? `rank--${n}` : ''}`}>
      {top ? <Crown size={13} aria-hidden="true" /> : null}
      {n}
    </span>
  )
}

const EMBLEM_ICONS: Record<string, LucideIcon> = {
  '✦': Sparkle,
  '⚔': Swords,
  '👑': Crown,
  '🐉': Flame,
  '🌸': Flower2,
  '🌙': Moon,
  '⚡': Zap,
  '🪶': Feather,
}

export const EMBLEM_CHOICES = ['✦', '⚔', '👑', '🐉', '🌸', '🌙', '⚡'] as const

/** Guild emblems are stored as short strings; draw them as game icons. */
export function Emblem({ value, color, size = 16 }: { value: string; color: string; size?: number }) {
  const Icon = EMBLEM_ICONS[value]
  return (
    <span className="emblem" style={{ color }} aria-hidden="true">
      {Icon ? <Icon size={size} /> : value}
    </span>
  )
}

export function EmblemIcon({ value, size = 16 }: { value: string; size?: number }) {
  const Icon = EMBLEM_ICONS[value] ?? Sparkle
  return <Icon size={size} aria-hidden="true" />
}

/** Field wrapper that wires label → control via an id */
export function Field({
  label,
  hint,
  children,
}: {
  label: ReactNode
  hint?: ReactNode
  children: (id: string) => ReactNode
}) {
  const id = useId()
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {hint ? <span className="field__hint">{hint}</span> : null}
    </div>
  )
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div className="notice notice--error" role="alert">
      <CircleAlert size={16} aria-hidden="true" />
      <span>{children}</span>
    </div>
  )
}

/**
 * Publishes the height of a bottom-anchored bar as `--dock-h`, so drawers,
 * the inspector and the camera tools always stop above it.
 */
export function useBottomInset(ref: RefObject<HTMLElement | null>, active = true) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !active) return
    const root = document.documentElement
    const apply = () => root.style.setProperty('--dock-h', `${Math.ceil(el.getBoundingClientRect().height) + 8}px`)
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(el)
    return () => {
      ro.disconnect()
      root.style.setProperty('--dock-h', '0px')
    }
  }, [ref, active])
}
