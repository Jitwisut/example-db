export type AppRoute =
  | { kind: 'home' }
  | { kind: 'build'; slug?: string }
  | { kind: 'visit_slug'; slug: string }
  | { kind: 'embed_slug'; slug: string }
  | { kind: 'visit_user'; username: string }
  | { kind: 'explore' }
  | { kind: 'sky' }
  | { kind: 'arena' }
  | { kind: 'duel' }
  | { kind: 'shop' }
  | { kind: 'market' }
  | { kind: 'season' }
  | { kind: 'admin' }
  | { kind: 'blitz'; roomCode?: string }

export function parseRoute(pathname: string): AppRoute {
  try {
    decodeURI(pathname)
  } catch {
    return { kind: 'home' }
  }
  const clean = pathname.replace(/\/+$/, '') || '/'
  if (clean === '/') return { kind: 'home' }
  if (clean === '/explore') return { kind: 'explore' }
  if (clean === '/sky') return { kind: 'sky' }
  if (clean === '/arena') return { kind: 'arena' }
  if (clean === '/duel') return { kind: 'duel' }
  if (clean === '/shop') return { kind: 'shop' }
  if (clean === '/market') return { kind: 'market' }
  if (clean === '/season') return { kind: 'season' }
  if (clean === '/admin') return { kind: 'admin' }
  if (clean === '/blitz') return { kind: 'blitz' }
  const blitzMatch = clean.match(/^\/blitz\/([^/]+)$/)
  if (blitzMatch) return { kind: 'blitz', roomCode: decodeURIComponent(blitzMatch[1]) }
  if (clean === '/build') return { kind: 'build' }
  const buildMatch = clean.match(/^\/build\/([^/]+)$/)
  if (buildMatch) return { kind: 'build', slug: decodeURIComponent(buildMatch[1]) }
  const embedMatch = clean.match(/^\/embed\/([^/]+)$/)
  if (embedMatch) return { kind: 'embed_slug', slug: decodeURIComponent(embedMatch[1]) }
  const visitMatch = clean.match(/^\/visit\/([^/]+)$/)
  if (visitMatch) return { kind: 'visit_slug', slug: decodeURIComponent(visitMatch[1]) }
  const userMatch = clean.match(/^\/@([^/]+)$/)
  if (userMatch) return { kind: 'visit_user', username: decodeURIComponent(userMatch[1]) }
  return { kind: 'home' }
}

export function navigateTo(path: string) {
  if (window.location.pathname !== path) {
    window.history.pushState({}, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }
}
