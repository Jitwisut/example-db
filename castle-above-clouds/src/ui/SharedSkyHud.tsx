import { ChevronDown, ChevronUp, Compass, Crown, Eye, Hammer, Link2, Mountain, Shield, Swords, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { ECONOMY } from '../domain/cosmetics'
import { WEATHER_PRESETS } from '../engine/weather'
import { weatherName } from '../i18n/content'
import { usePrefs } from '../i18n/prefs'
import type { SkyBridge, SkyGuild, SkyNode } from '../sql/types'
import { EmblemIcon, IconButton, PanelHead, Rank, Stardust, useBottomInset } from './kit'

interface SharedSkyHudProps {
  nodes: SkyNode[]
  selectedNode: SkyNode | null
  myUsername?: string | null
  bridges: SkyBridge[]
  guilds: SkyGuild[]
  activeGuildFilter: string | null
  onSelectNode: (node: SkyNode | null) => void
  onFocusNode: (worldId: string) => void
  onFocusCrownRing: () => void
  onFocusAllSky: () => void
  onVisitWorld: (slug: string) => void
  onOpenSocialModal: (tab: 'bridges' | 'guilds', targetWorldId?: string | null) => void
  onClearGuildFilter: () => void
  onEnterDuel: () => void
  onReturnBuild: () => void
}

export function SharedSkyHud({
  nodes,
  selectedNode,
  myUsername,
  bridges,
  guilds,
  activeGuildFilter,
  onSelectNode,
  onFocusNode,
  onFocusCrownRing,
  onFocusAllSky,
  onVisitWorld,
  onOpenSocialModal,
  onClearGuildFilter,
  onEnterDuel,
  onReturnBuild,
}: SharedSkyHudProps) {
  const { t, lang } = usePrefs()
  const [listOpen, setListOpen] = useState(true)
  const barRef = useRef<HTMLDivElement | null>(null)
  useBottomInset(barRef)
  const myNode = myUsername ? nodes.find((n) => n.world.owner_username === myUsername) : null
  const activeGuild = activeGuildFilter ? guilds.find((g) => g.id === activeGuildFilter) : null
  const acceptedBridgeCount = bridges.filter((b) => b.status === 'accepted').length
  const selectedGuild = selectedNode ? guilds.find((g) => g.member_world_ids.includes(selectedNode.world.id)) : null

  return (
    <>
      <aside className="side-list panel" aria-labelledby="sky-ranking-title">
        <div className="side-list__head">
          <div>
            <h2 id="sky-ranking-title" className="panel-title" style={{ fontSize: 'var(--fs-lg)' }}>
              {t('sky.ranking')}
            </h2>
            <div className="field__hint">
              {t('sky.count', { n: nodes.length })} · {t('sky.rule')}
            </div>
          </div>
          <IconButton
            label={listOpen ? t('sky.hideList') : t('sky.showList')}
            icon={listOpen ? ChevronUp : ChevronDown}
            ghost
            size="sm"
            aria-expanded={listOpen}
            onClick={() => setListOpen((v) => !v)}
            tipSide="left"
          />
        </div>
        {listOpen ? (
          <div className="side-list__body">
            {nodes.slice(0, 12).map((n) => (
              <button
                key={n.world.id}
                type="button"
                className="list-row"
                aria-pressed={selectedNode?.world.id === n.world.id}
                onClick={() => {
                  onSelectNode(n)
                  onFocusNode(n.world.id)
                }}
              >
                <Rank n={n.rank} />
                <span className="list-row__main">
                  <span className="list-row__title" style={{ display: 'block' }}>
                    {n.world.title}
                  </span>
                  <span className="list-row__meta" style={{ display: 'block' }}>
                    @{n.world.owner_username} · {t('common.elo', { n: n.elo })}
                  </span>
                </span>
                <span className={`num ${n.tier === 'crown' ? 'text-brass' : 'muted'}`} style={{ fontSize: 'var(--fs-xs)' }}>
                  {t('common.meters', { n: n.skyAltitude })}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </aside>

      {selectedNode ? (
        <aside className="inspector panel" aria-label={selectedNode.world.title}>
          <PanelHead
            eyebrow={
              selectedNode.tier === 'crown' ? (
                <>
                  <Crown size={13} aria-hidden="true" /> {t('sky.crownRank', { n: selectedNode.rank })}
                </>
              ) : (
                t('common.rank', { n: selectedNode.rank })
              )
            }
            title={selectedNode.world.title}
            onClose={() => onSelectNode(null)}
          />
          <div className="field__hint">{t('common.by', { user: selectedNode.world.owner_username })}</div>
          <div className="row">
            <span className="chip chip--brass">{t('common.meters', { n: selectedNode.skyAltitude })}</span>
            <span className="chip chip--sky">{t('common.elo', { n: selectedNode.elo })}</span>
            <span className="chip">{weatherName(WEATHER_PRESETS[selectedNode.world.weather] ?? WEATHER_PRESETS.moonlit, lang)}</span>
          </div>
          <div className="field__hint">
            {t('explore.stats', {
              b: selectedNode.world.stats?.buildings ?? 0,
              d: selectedNode.world.stats?.decorations ?? 0,
              l: selectedNode.world.stats?.lanterns ?? 0,
            })}{' '}
            · {t('common.visits', { n: selectedNode.world.visit_count })}
          </div>
          {selectedGuild ? (
            <div className="row" style={{ color: selectedGuild.crest_color, fontSize: 'var(--fs-sm)' }}>
              <EmblemIcon value={selectedGuild.emblem} size={15} />
              {t('sky.guildOf', { name: selectedGuild.name, n: selectedGuild.members.length })}
            </div>
          ) : null}
          <button type="button" className="btn btn--primary btn--block" onClick={() => onVisitWorld(selectedNode.world.slug)}>
            <Compass size={16} aria-hidden="true" /> {t('sky.visit')}
          </button>
          <button type="button" className="btn btn--block" onClick={() => onOpenSocialModal('bridges', selectedNode.world.id)}>
            <Link2 size={15} aria-hidden="true" /> {t('sky.requestBridge')}
          </button>
        </aside>
      ) : null}

      <div ref={barRef} className="hud-bottom panel" role="toolbar" aria-label={t('sky.hudLabel')}>
        <button type="button" className="btn btn--ghost" onClick={onFocusCrownRing}>
          <Crown size={16} className="text-brass" aria-hidden="true" /> {t('sky.crownRing')}
        </button>
        <button type="button" className="btn btn--ghost" onClick={onFocusAllSky}>
          <Eye size={16} aria-hidden="true" /> {t('sky.wide')}
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => onOpenSocialModal('bridges', null)}>
          <Link2 size={16} aria-hidden="true" /> {t('sky.bridges', { n: acceptedBridgeCount })}
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => onOpenSocialModal('guilds', null)}>
          <Shield size={16} aria-hidden="true" /> {t('sky.guilds', { n: guilds.length })}
        </button>
        {activeGuild ? (
          <button type="button" className="btn is-active" onClick={onClearGuildFilter}>
            <EmblemIcon value={activeGuild.emblem} size={15} /> {t('sky.clearGuild', { name: activeGuild.name })}
            <X size={14} aria-hidden="true" />
          </button>
        ) : null}
        {myNode ? (
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              onSelectNode(myNode)
              onFocusNode(myNode.world.id)
            }}
          >
            <Mountain size={16} aria-hidden="true" /> {t('sky.myIsland', { n: myNode.rank })}
          </button>
        ) : null}
        <button type="button" className="btn btn--primary" onClick={onEnterDuel}>
          <Swords size={16} aria-hidden="true" /> {t('nav.duel')} <Stardust amount={`+${ECONOMY.rewardVote}`} size={12} />
        </button>
        <button type="button" className="btn" onClick={onReturnBuild}>
          <Hammer size={16} aria-hidden="true" /> {t('nav.build')}
        </button>
      </div>
    </>
  )
}

/** Shown in the builder when a distant champion island on the horizon is clicked */
export function CrownHorizonPopup({
  node,
  onClose,
  onVisit,
  onOpenSharedSky,
}: {
  node: SkyNode | null
  onClose: () => void
  onVisit: (slug: string) => void
  onOpenSharedSky: () => void
}) {
  const { t } = usePrefs()
  if (!node) return null
  return (
    <aside className="inspector panel" aria-label={node.world.title}>
      <PanelHead
        eyebrow={
          <>
            <Crown size={13} aria-hidden="true" /> {t('crown.title', { n: node.rank })}
          </>
        }
        title={node.world.title}
        onClose={onClose}
      />
      <p className="quote" style={{ fontSize: 'var(--fs-sm)', color: 'var(--ink-2)' }}>
        {t('crown.desc', { user: node.world.owner_username, alt: node.skyAltitude, elo: node.elo })}
      </p>
      <div className="grid-2">
        <button type="button" className="btn btn--primary" onClick={() => onVisit(node.world.slug)}>
          <Compass size={15} aria-hidden="true" /> {t('crown.visit')}
        </button>
        <button type="button" className="btn" onClick={onOpenSharedSky}>
          {t('crown.openSky')}
        </button>
      </div>
    </aside>
  )
}
