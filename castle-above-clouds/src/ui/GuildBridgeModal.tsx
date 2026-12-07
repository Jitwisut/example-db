import { ArrowLeftRight, Check, Compass, Crown, Link2, LogIn, Shield, Trash2, Users, X } from 'lucide-react'
import { useState } from 'react'
import { usePrefs } from '../i18n/prefs'
import type { TKey } from '../i18n/th'
import type { AuthSession } from '../services'
import type { PublishedWorld, SkyBridge, SkyBridgeType, SkyGuild, SkyNode } from '../sql/types'
import { ConfirmButton, EMBLEM_CHOICES, Emblem, EmblemIcon, ErrorNote, Field, Modal, Swatches } from './kit'

interface GuildBridgeModalProps {
  session: AuthSession | null
  skyNodes: SkyNode[]
  myWorlds: PublishedWorld[]
  bridges: SkyBridge[]
  guilds: SkyGuild[]
  activeGuildFilter: string | null
  initialTab?: 'bridges' | 'guilds'
  initialTargetWorldId?: string | null
  onClose: () => void
  onOpenAuth: () => void
  onRequestBridge: (fromWorldId: string, toWorldId: string, type: SkyBridgeType) => Promise<void>
  onRespondBridge: (bridgeId: string, accept: boolean) => Promise<void>
  onRemoveBridge: (bridgeId: string) => Promise<void>
  onCreateGuild: (input: { name: string; emblem: string; crestColor: string; worldId: string }) => Promise<void>
  onJoinGuild: (guildId: string, worldId: string) => Promise<void>
  onLeaveGuild: (guildId: string, worldId: string) => Promise<void>
  onFilterGuild: (guildId: string | null) => void
  onFocusWorldOnSky: (worldId: string) => void
}

const CREST_COLORS = ['#66f5c2', '#f2c27b', '#7be8ff', '#c08cff', '#ff7fb8', '#ff8c52']
const BRIDGE_TYPES: SkyBridgeType[] = ['sky_ferry', 'lantern_chain', 'timber']

export function GuildBridgeModal({
  session,
  skyNodes,
  myWorlds,
  bridges,
  guilds,
  activeGuildFilter,
  initialTab = 'bridges',
  initialTargetWorldId,
  onClose,
  onOpenAuth,
  onRequestBridge,
  onRespondBridge,
  onRemoveBridge,
  onCreateGuild,
  onJoinGuild,
  onLeaveGuild,
  onFilterGuild,
  onFocusWorldOnSky,
}: GuildBridgeModalProps) {
  const { t } = usePrefs()
  const [tab, setTab] = useState<'bridges' | 'guilds'>(initialTab)
  const [fromWorldId, setFromWorldId] = useState(myWorlds[0]?.id ?? '')
  const [toWorldId, setToWorldId] = useState(initialTargetWorldId ?? skyNodes[0]?.world.id ?? '')
  const [bridgeType, setBridgeType] = useState<SkyBridgeType>('sky_ferry')

  const [guildName, setGuildName] = useState('')
  const [guildEmblem, setGuildEmblem] = useState<string>(EMBLEM_CHOICES[0])
  const [guildColor, setGuildColor] = useState('#7be8ff')
  const [guildWorldId, setGuildWorldId] = useState(myWorlds[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const effectiveFromId = fromWorldId || myWorlds[0]?.id || ''
  const effectiveGuildWorldId = guildWorldId || myWorlds[0]?.id || ''
  const effectiveToId =
    toWorldId && toWorldId !== effectiveFromId ? toWorldId : skyNodes.find((n) => n.world.id !== effectiveFromId)?.world.id ?? ''
  const myWorldIds = new Set(myWorlds.map((w) => w.id))
  const canAct = Boolean(session) && myWorlds.length > 0

  const wrap = async (fn: () => Promise<void>) => {
    if (busy) return
    setErr(null)
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const statusChip = (status: SkyBridge['status']) =>
    status === 'accepted' ? 'chip--ok' : status === 'pending' ? 'chip--brass' : 'chip--danger'

  return (
    <Modal title={t('social.title')} eyebrow={t('social.eyebrow')} wide onClose={onClose}>
      <div className="row-between">
        <div className="seg" role="tablist" aria-label={t('social.title')}>
          <button type="button" role="tab" aria-selected={tab === 'bridges'} className="seg__item" onClick={() => setTab('bridges')}>
            <Link2 size={15} aria-hidden="true" /> {t('social.tabBridges', { n: bridges.filter((b) => b.status === 'accepted').length })}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'guilds'} className="seg__item" onClick={() => setTab('guilds')}>
            <Shield size={15} aria-hidden="true" /> {t('social.tabGuilds', { n: guilds.length })}
          </button>
        </div>
        {activeGuildFilter ? (
          <button type="button" className="btn btn--ghost" onClick={() => onFilterGuild(null)}>
            <X size={15} aria-hidden="true" /> {t('social.showAll')}
          </button>
        ) : null}
      </div>

      {err ? <ErrorNote>{err}</ErrorNote> : null}

      {!session ? (
        <div className="notice notice--brass row-between">
          <span>{t('social.signIn')}</span>
          <button type="button" className="btn btn--primary btn--sm" onClick={onOpenAuth}>
            <LogIn size={15} aria-hidden="true" /> {t('nav.signIn')}
          </button>
        </div>
      ) : myWorlds.length === 0 ? (
        <div className="notice">{t('social.needWorld')}</div>
      ) : null}

      {tab === 'bridges' ? (
        <div className="stack">
          {canAct ? (
            <form
              className="box stack"
              onSubmit={(e) => {
                e.preventDefault()
                void wrap(() => onRequestBridge(effectiveFromId, effectiveToId, bridgeType))
              }}
            >
              <h3 className="section-label" style={{ margin: 0 }}>
                {t('bridge.form')}
              </h3>
              <div className="grid-3">
                <Field label={t('bridge.from')}>
                  {(id) => (
                    <select id={id} className="select" value={effectiveFromId} onChange={(e) => setFromWorldId(e.target.value)}>
                      {myWorlds.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.title}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label={t('bridge.to')}>
                  {(id) => (
                    <select id={id} className="select" value={effectiveToId} onChange={(e) => setToWorldId(e.target.value)}>
                      {skyNodes
                        .filter((n) => n.world.id !== effectiveFromId)
                        .map((n) => (
                          <option key={n.world.id} value={n.world.id}>
                            #{n.rank} {n.world.title} (@{n.world.owner_username})
                          </option>
                        ))}
                    </select>
                  )}
                </Field>
                <Field label={t('bridge.type')}>
                  {(id) => (
                    <select id={id} className="select" value={bridgeType} onChange={(e) => setBridgeType(e.target.value as SkyBridgeType)}>
                      {BRIDGE_TYPES.map((bt) => (
                        <option key={bt} value={bt}>
                          {t(`bridge.type.${bt}` as TKey)}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              </div>
              <button
                type="submit"
                className="btn btn--primary"
                style={{ alignSelf: 'flex-end' }}
                disabled={busy || !effectiveFromId || !effectiveToId}
                aria-busy={busy}
              >
                <Link2 size={15} aria-hidden="true" /> {t('bridge.send')}
              </button>
            </form>
          ) : null}

          <div className="list scroll-area">
            {bridges.length === 0 ? (
              <div className="empty-state">{t('bridge.empty')}</div>
            ) : (
              bridges.map((b) => (
                <div key={b.id} className="list-row" style={{ flexWrap: 'wrap' }}>
                  <div className="list-row__main">
                    <div className="list-row__title row" style={{ gap: '0.4rem' }}>
                      {b.from_title}
                      <ArrowLeftRight size={14} className="text-brass" aria-label="↔" />
                      {b.to_title}
                    </div>
                    <div className="row" style={{ gap: '0.4rem', marginTop: '0.2rem' }}>
                      <span className="field__hint">{t(`bridge.type.${b.bridge_type}` as TKey)}</span>
                      <span className={`chip ${statusChip(b.status)}`}>{t(`bridge.status.${b.status}` as TKey)}</span>
                    </div>
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn--sm btn--ghost"
                      onClick={() => {
                        onFocusWorldOnSky(b.from_world_id)
                        onClose()
                      }}
                    >
                      <Compass size={14} aria-hidden="true" /> {t('bridge.focus')}
                    </button>
                    {(() => {
                      const targetNode = skyNodes.find((n) => n.world.id === b.to_world_id)
                      const isTargetOwner = Boolean(session && myWorldIds.has(b.to_world_id) && b.requester_id !== session.userId)
                      const isLocalNpcTarget = Boolean(
                        session && targetNode?.world.owner_id.startsWith('seed_user_') && b.requester_id === session.userId,
                      )
                      return b.status === 'pending' && (isTargetOwner || isLocalNpcTarget) ? (
                        <>
                          <button type="button" className="btn btn--sm btn--primary" disabled={busy} onClick={() => void wrap(() => onRespondBridge(b.id, true))}>
                            <Check size={14} aria-hidden="true" /> {t('bridge.accept')}
                          </button>
                          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void wrap(() => onRespondBridge(b.id, false))}>
                            {t('bridge.decline')}
                          </button>
                        </>
                      ) : null
                    })()}
                    {session &&
                    (b.requester_id === session.userId || myWorldIds.has(b.from_world_id) || myWorldIds.has(b.to_world_id)) ? (
                      <ConfirmButton
                        className="icon-btn icon-btn--sm btn--danger"
                        ariaLabel={t('bridge.remove')}
                        confirmText=""
                        disabled={busy}
                        onConfirm={() => void wrap(() => onRemoveBridge(b.id))}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </ConfirmButton>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="stack">
          {canAct ? (
            <form
              className="box stack"
              onSubmit={(e) => {
                e.preventDefault()
                if (busy || guildName.trim().length < 2 || !effectiveGuildWorldId) return
                void wrap(async () => {
                  await onCreateGuild({ name: guildName.trim(), emblem: guildEmblem, crestColor: guildColor, worldId: effectiveGuildWorldId })
                  setGuildName('')
                })
              }}
            >
              <h3 className="section-label" style={{ margin: 0 }}>
                {t('guild.form')}
              </h3>
              <div className="grid-2">
                <Field label={t('guild.name')}>
                  {(id) => (
                    <input
                      id={id}
                      className="input"
                      value={guildName}
                      onChange={(e) => setGuildName(e.target.value)}
                      placeholder={t('guild.namePh')}
                      maxLength={40}
                    />
                  )}
                </Field>
                <Field label={t('guild.world')}>
                  {(id) => (
                    <select id={id} className="select" value={effectiveGuildWorldId} onChange={(e) => setGuildWorldId(e.target.value)}>
                      {myWorlds.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.title}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              </div>
              <div className="grid-2">
                <div className="field">
                  <span className="field__label">{t('guild.emblem')}</span>
                  <div className="row" role="group" aria-label={t('guild.emblem')} style={{ gap: '0.35rem' }}>
                    {EMBLEM_CHOICES.map((em) => (
                      <button
                        key={em}
                        type="button"
                        className="icon-btn"
                        aria-pressed={guildEmblem === em}
                        aria-label={`${t('guild.emblem')} ${EMBLEM_CHOICES.indexOf(em) + 1}`}
                        style={{ color: guildColor }}
                        onClick={() => setGuildEmblem(em)}
                      >
                        <EmblemIcon value={em} size={17} />
                      </button>
                    ))}
                  </div>
                </div>
                <Swatches
                  label={t('guild.color')}
                  options={CREST_COLORS.map((c, i) => ({ id: c, hex: c, name: `${t('guild.color')} ${i + 1}` }))}
                  value={guildColor}
                  onChange={setGuildColor}
                />
              </div>
              <div className="row-between">
                <Emblem value={guildEmblem} color={guildColor} size={18} />
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={busy || guildName.trim().length < 2 || !effectiveGuildWorldId}
                  aria-busy={busy}
                >
                  <Shield size={15} aria-hidden="true" /> {t('guild.create')}
                </button>
              </div>
            </form>
          ) : null}

          <div className="list scroll-area">
            {guilds.length === 0 ? (
              <div className="empty-state">{t('guild.empty')}</div>
            ) : (
              guilds.map((g) => {
                const myMember = g.members.find((m) => myWorldIds.has(m.world_id))
                const isFiltered = activeGuildFilter === g.id
                return (
                  <div key={g.id} className="box stack-sm" style={{ borderColor: `${g.crest_color}66` }}>
                    <div className="row-between">
                      <div className="row" style={{ gap: 'var(--sp-3)' }}>
                        <Emblem value={g.emblem} color={g.crest_color} />
                        <div>
                          <div style={{ fontWeight: 600 }}>{g.name}</div>
                          <div className="field__hint row" style={{ gap: '0.3rem' }}>
                            <Users size={13} aria-hidden="true" /> {t('guild.members', { n: g.members.length })}
                          </div>
                        </div>
                      </div>
                      <div className="row">
                        <button
                          type="button"
                          className="btn btn--sm"
                          aria-pressed={isFiltered}
                          onClick={() => {
                            onFilterGuild(isFiltered ? null : g.id)
                            if (g.members[0]) onFocusWorldOnSky(g.members[0].world_id)
                            onClose()
                          }}
                        >
                          {isFiltered ? t('guild.unfocus') : t('guild.focus')}
                        </button>
                        {canAct && !myMember && g.members.length < 5 ? (
                          <button
                            type="button"
                            className="btn btn--sm btn--primary"
                            disabled={busy}
                            onClick={() => void wrap(() => onJoinGuild(g.id, effectiveGuildWorldId))}
                          >
                            {t('guild.join')}
                          </button>
                        ) : null}
                        {myMember ? (
                          <ConfirmButton className="btn btn--sm btn--danger" disabled={busy} onConfirm={() => void wrap(() => onLeaveGuild(g.id, myMember.world_id))}>
                            {t('guild.leave')}
                          </ConfirmButton>
                        ) : null}
                      </div>
                    </div>
                    <div className="row" style={{ gap: '0.35rem' }}>
                      {g.members.map((m) => (
                        <button
                          key={m.world_id}
                          type="button"
                          className="btn btn--sm btn--ghost"
                          onClick={() => {
                            onFocusWorldOnSky(m.world_id)
                            onClose()
                          }}
                        >
                          {m.role === 'leader' ? <Crown size={13} className="text-brass" aria-label={t('guild.leader')} /> : null}
                          {m.world_title} <span className="muted">@{m.owner_username}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
