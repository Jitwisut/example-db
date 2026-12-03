import { Camera, Crown, Flame, Globe, Hammer, History, Pencil } from 'lucide-react'
import { useRef } from 'react'
import { usePrefs } from '../i18n/prefs'
import type { PublishedWorld } from '../sql/types'
import { IconButton, useBottomInset } from './kit'

export function VisitorBar(props: {
  world: PublishedWorld
  lanternCount: number
  canReplay: boolean
  isOwner: boolean
  onRelease: () => void
  onReplay: () => void
  onPhoto: () => void
  onBackSky: () => void
  onEdit: () => void
  onBuildOwn: () => void
}) {
  const { t } = usePrefs()
  const ref = useRef<HTMLDivElement | null>(null)
  useBottomInset(ref)
  const w = props.world
  return (
    <div ref={ref} className="hud-bottom hud-bottom--wide panel" role="region" aria-label={t('visit.owner', { user: w.owner_username })}>
      <div className="hud-bottom__info">
        <div className="hud-title">{t('visit.owner', { user: w.owner_username })}</div>
        <div className="hud-meta">
          {w.crown_rank ? (
            <span className="text-brass">
              <Crown size={12} aria-hidden="true" style={{ verticalAlign: '-0.1rem' }} /> {t('visit.crown', { n: w.crown_rank })} ·{' '}
            </span>
          ) : null}
          {t('common.elo', { n: w.elo_rating })} · {t('common.visits', { n: w.visit_count })}
        </div>
        <div className="hud-meta">{t('visit.lanterns', { n: props.lanternCount })}</div>
      </div>
      <button type="button" className="btn btn--primary" onClick={props.onRelease}>
        <Flame size={16} aria-hidden="true" /> {t('visit.release')}
      </button>
      {props.canReplay ? (
        <IconButton label={t('visit.replay')} icon={History} onClick={props.onReplay} />
      ) : null}
      <IconButton label={t('tool.photo')} icon={Camera} onClick={props.onPhoto} />
      <IconButton label={t('visit.backSky')} icon={Globe} onClick={props.onBackSky} />
      {props.isOwner ? (
        <button type="button" className="btn" onClick={props.onEdit}>
          <Pencil size={15} aria-hidden="true" /> {t('visit.edit')}
        </button>
      ) : (
        <button type="button" className="btn" onClick={props.onBuildOwn}>
          <Hammer size={15} aria-hidden="true" /> {t('visit.buildOwn')}
        </button>
      )}
    </div>
  )
}
