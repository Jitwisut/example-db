import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { en } from './en'
import { th, type TKey } from './th'

export type Lang = 'th' | 'en'
export type TextScale = 'md' | 'lg' | 'xl'
export type TFn = (key: TKey, vars?: Record<string, string | number>) => string

interface StoredPrefs {
  lang: Lang
  textScale: TextScale
  /** null = follow the operating system's reduced-motion setting */
  reducedMotion: boolean | null
  colorAssist: boolean
}

interface PrefsValue extends Omit<StoredPrefs, 'reducedMotion'> {
  /** Resolved value (explicit choice, or the OS preference) */
  reducedMotion: boolean
  t: TFn
  setLang: (lang: Lang) => void
  setTextScale: (scale: TextScale) => void
  setReducedMotion: (on: boolean) => void
  setColorAssist: (on: boolean) => void
}

const STORAGE_KEY = 'cac_prefs_v1'
const DICTS: Record<Lang, Record<TKey, string>> = { th, en }
const TEXT_SCALE_PCT: Record<TextScale, string> = { md: '100%', lg: '112.5%', xl: '125%' }

export function translate(lang: Lang, key: TKey, vars?: Record<string, string | number>): string {
  const dict = DICTS[lang]
  const raw =
    (dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : undefined) ??
    (Object.prototype.hasOwnProperty.call(th, key) ? th[key] : undefined) ??
    String(key)
  if (!vars) return raw
  return raw.replace(/\{(\w+)\}/g, (_, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : `{${name}}`,
  )
}

function readStored(): StoredPrefs {
  // Thai is the game's original language; players switch to English in the menu.
  const defaults: StoredPrefs = { lang: 'th', textScale: 'md', reducedMotion: null, colorAssist: false }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>
    return {
      lang: parsed.lang === 'en' || parsed.lang === 'th' ? parsed.lang : defaults.lang,
      textScale: parsed.textScale === 'lg' || parsed.textScale === 'xl' ? parsed.textScale : 'md',
      reducedMotion: typeof parsed.reducedMotion === 'boolean' ? parsed.reducedMotion : null,
      colorAssist: Boolean(parsed.colorAssist),
    }
  } catch {
    return defaults
  }
}

function useSystemReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)'
  const [on, setOn] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches)
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return
    const mq = matchMedia(query)
    const onChange = () => setOn(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return on
}

const PrefsContext = createContext<PrefsValue | null>(null)

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<StoredPrefs>(readStored)
  const systemReduced = useSystemReducedMotion()
  const reducedMotion = stored.reducedMotion ?? systemReduced

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
    } catch {
      /* storage unavailable: keep in memory only */
    }
  }, [stored])

  useEffect(() => {
    const root = document.documentElement
    root.lang = stored.lang
    root.style.fontSize = TEXT_SCALE_PCT[stored.textScale]
    root.dataset.motion = reducedMotion ? 'reduce' : 'full'
    root.dataset.colorAssist = stored.colorAssist ? 'on' : 'off'
  }, [stored.lang, stored.textScale, stored.colorAssist, reducedMotion])

  const t = useCallback<TFn>((key, vars) => translate(stored.lang, key, vars), [stored.lang])

  const value = useMemo<PrefsValue>(
    () => ({
      lang: stored.lang,
      textScale: stored.textScale,
      colorAssist: stored.colorAssist,
      reducedMotion,
      t,
      setLang: (lang) => setStored((s) => ({ ...s, lang })),
      setTextScale: (textScale) => setStored((s) => ({ ...s, textScale })),
      setReducedMotion: (on) => setStored((s) => ({ ...s, reducedMotion: on })),
      setColorAssist: (on) => setStored((s) => ({ ...s, colorAssist: on })),
    }),
    [stored, reducedMotion, t],
  )

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>
}

export function usePrefs(): PrefsValue {
  const ctx = useContext(PrefsContext)
  if (!ctx) throw new Error('usePrefs must be used inside <PrefsProvider>')
  return ctx
}
