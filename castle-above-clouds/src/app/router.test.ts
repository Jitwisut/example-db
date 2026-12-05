import { expect, it } from 'vitest'
import { parseRoute } from './router'

it('handles invalid escape sequences in shared URLs', () => {
  expect(parseRoute('/visit/50%')).toEqual({ kind: 'home' })
  expect(parseRoute('/visit/sky-castle')).toEqual({ kind: 'visit_slug', slug: 'sky-castle' })
})
