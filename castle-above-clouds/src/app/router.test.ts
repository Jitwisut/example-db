import { describe, expect, it } from 'vitest'
import { parseRoute } from './router'

describe('parseRoute security & normalization', () => {
  it('handles invalid escape sequences, encoded slashes, and malformed embed routes safely', () => {
    expect(parseRoute('/visit/50%')).toEqual({ kind: 'home' })
    expect(parseRoute('/visit/sky-castle')).toEqual({ kind: 'visit_slug', slug: 'sky-castle' })
    expect(parseRoute('/embed/sky-castle')).toEqual({ kind: 'embed_slug', slug: 'sky-castle' })
    expect(parseRoute('/embed/')).toEqual({ kind: 'home' })
    expect(parseRoute('/embed/a%2Fb')).toEqual({ kind: 'home' })
    expect(parseRoute('/visit/a%2Fb')).toEqual({ kind: 'home' })
    expect(parseRoute('/@alice%2Fbob')).toEqual({ kind: 'home' })
    expect(parseRoute('/SHOP')).toEqual({ kind: 'shop' })
    expect(parseRoute('//visit//sky-castle/')).toEqual({ kind: 'visit_slug', slug: 'sky-castle' })
  })
})
