import { MAPPED_TABLES } from './schema'
import type { MappedTable } from './types'
import { splitSqlStatements } from './validator'

const MAPPED = new Set<string>(MAPPED_TABLES)
const AGG = /\b(count|sum|avg|min|max|total|group_concat)\s*\(/i

export type QueryPlan =
  | { kind: 'empty' | 'multi' | 'other' }
  | { kind: 'unsupported'; why: string }
  | { kind: 'mutation'; verb: string; table: string }
  | {
      kind: 'select' | 'where' | 'order'
      table: MappedTable
      list: string
      where: string
      orderExpr: string
      ordCol?: number
      companion: string
    }
  | {
      kind: 'join'
      A: MappedTable
      B: MappedTable
      ra: string
      rb: string
      k1: string
      k2: string
      left: boolean
      companion: string
    }
  | {
      kind: 'group'
      table: MappedTable
      col: string
      companion: string
    }

export function cleanSQL(sql: string): string {
  let out = ''
  let i = 0
  const space = () => {
    if (out && !out.endsWith(' ')) out += ' '
  }
  while (i < sql.length) {
    const c = sql[i]
    if (c === "'" || c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c
      let j = i + 1
      while (j < sql.length && !(sql[j] === close && !(close !== ']' && sql[j + 1] === close))) {
        j += sql[j] === close ? 2 : 1
      }
      out += sql.slice(i, j + 1)
      i = j + 1
      continue
    }
    if (c === '-' && sql[i + 1] === '-') {
      const j = sql.indexOf('\n', i)
      i = j < 0 ? sql.length : j
      space()
      continue
    }
    if (c === '/' && sql[i + 1] === '*') {
      const j = sql.indexOf('*/', i + 2)
      i = j < 0 ? sql.length : j + 2
      space()
      continue
    }
    if (/\s/.test(c)) {
      space()
      i++
      continue
    }
    out += c
    i++
  }
  return out.trim().replace(/;\s*$/, '')
}

export function splitTop(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  let q: string | null = null
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      cur += ch
      if (ch === q) {
        if (text[i + 1] === q) {
          cur += text[i + 1]
          i++
        } else {
          q = null
        }
      }
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      q = ch
      cur += ch
      continue
    }
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    if (ch === ',' && !depth) {
      out.push(cur.trim())
      cur = ''
      continue
    }
    cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

const shiftOrderBy = (terms: string[], shift: number): string[] =>
  terms.map((t) => t.replace(/^(\d+)(?=\s*(?:asc|desc)?\s*$)/i, (n) => String(+n + shift)))

export function planQuery(sql: string): QueryPlan {
  const s = cleanSQL(sql)
  if (!s) return { kind: 'empty' }
  if (splitSqlStatements(sql).length > 1) return { kind: 'multi' }

  const mut = s.match(/^(insert(?:\s+or\s+\w+)?\s+into|replace\s+into|update(?:\s+or\s+\w+)?|delete\s+from)\s+(\w+)/i)
  if (mut) {
    return { kind: 'mutation', verb: mut[1].split(' ')[0].toLowerCase(), table: mut[2].toLowerCase() }
  }
  if (!/^select\b/i.test(s)) return { kind: 'other' }

  const J =
    /^select\s+(.+?)\s+from\s+(\w+)(?:\s+(?:as\s+)?(?!(?:inner|left|join|where|on|cross)\b)(\w+))?\s+((?:inner\s+|left\s+(?:outer\s+)?)?join)\s+(\w+)(?:\s+(?:as\s+)?(?!(?:on|where)\b)(\w+))?\s+on\s+([\w.]+)\s*=\s*([\w.]+)\s*(where\s+.+?)?\s*(order\s+by\s+.+?)?\s*(limit\s+\d+(?:\s+offset\s+\d+)?)?$/i
  const jm = s.match(J)
  if (jm) {
    const [, list, ta, aa, jt, tb, ab, k1, k2, where = '', order = '', limit = ''] = jm
    const A = ta.toLowerCase()
    const B = tb.toLowerCase()
    if (!MAPPED.has(A) || !MAPPED.has(B) || AGG.test(list) || /\bgroup\s+by\b/i.test(s)) {
      return { kind: 'unsupported', why: 'JOIN with aggregates' }
    }
    const ra = aa || ta
    const rb = ab || tb
    const keep = !!(limit && order)
    const orderBy = keep
      ? 'ORDER BY ' + shiftOrderBy(splitTop(order.replace(/^order\s+by\s+/i, '')), 2).join(', ')
      : ''
    return {
      kind: 'join',
      A: A as MappedTable,
      B: B as MappedTable,
      ra,
      rb,
      k1,
      k2,
      left: /left/i.test(jt),
      companion: `SELECT ${ra}.id, ${rb}.id${keep ? ', ' + list : ''} FROM ${ta}${aa ? ' ' + aa : ''} ${jt} ${tb}${ab ? ' ' + ab : ''} ON ${k1} = ${k2} ${where} ${keep ? orderBy + ' ' + limit : ''}`,
    }
  }

  const G =
    /^select\s+([\w.]+)\s*,\s*count\(\s*(?:\*|[\w.]+)\s*\)(?:\s+as\s+\w+)?\s+from\s+(\w+)(?:\s+(?:as\s+)?(?!(?:where|group)\b)(\w+))?\s*(where\s+.+?)?\s*group\s+by\s+([\w.]+)\s*(having\s+.+?)?\s*(order\s+by\s+.+?)?$/i
  const gm = s.match(G)
  if (gm) {
    const [, col, t, alias, where = '', gcol] = gm
    const T = t.toLowerCase()
    if (MAPPED.has(T) && col.split('.').pop()?.toLowerCase() === gcol.split('.').pop()?.toLowerCase()) {
      const ref = alias || t
      return {
        kind: 'group',
        table: T as MappedTable,
        col,
        companion: `SELECT ${ref}.id, ${col} FROM ${t}${alias ? ' ' + alias : ''} ${where}`,
      }
    }
  }

  const S =
    /^select\s+(distinct\s+)?(.+?)\s+from\s+(\w+)(?:\s+(?:as\s+)?(?!(?:where|order|limit|group)\b)(\w+))?\s*(where\s+.+?)?\s*(order\s+by\s+(.+?))?\s*(limit\s+\d+(?:\s*(?:offset|,)\s*\d+)?)?$/i
  const sm = s.match(S)
  if (sm) {
    const [, distinct, list, t, alias, where = '', order = '', orderExpr = '', limit = ''] = sm
    const T = t.toLowerCase()
    if (!MAPPED.has(T)) return { kind: 'unsupported', why: `table "${t}" has no 3D counterpart` }
    if (distinct || AGG.test(list) || /\bgroup\s+by\b/i.test(s)) {
      return { kind: 'unsupported', why: 'aggregated / DISTINCT rows no longer map to single objects' }
    }
    const ref = alias || t
    const kind = order ? 'order' : where ? 'where' : 'select'
    const extra = list.trim() === '*' ? `, ${ref}.*` : `, ${list}`
    const items = list.trim() === '*' ? null : splitTop(list)
    const aliasOf = new Map(
      (items ?? [])
        .map((it) => it.match(/^(.+?)\s+as\s+"?(\w+)"?$/i))
        .filter((x): x is RegExpMatchArray => Boolean(x))
        .map((a) => [a[2].toLowerCase(), a[1]]),
    )
    const terms = order ? splitTop(orderExpr) : []
    const firstOrder = (terms[0] ?? '').replace(/\s+(asc|desc)\s*$/i, '').trim()
    let ordExpr = firstOrder
    let ordCol: number | undefined
    if (/^\d+$/.test(firstOrder)) {
      const it = items?.[+firstOrder - 1]
      if (it) ordExpr = it.replace(/\s+as\s+"?\w+"?$/i, '')
      else {
        ordExpr = 'NULL'
        ordCol = +firstOrder + 1
      }
    } else if (aliasOf.has(firstOrder.toLowerCase())) {
      ordExpr = aliasOf.get(firstOrder.toLowerCase())!
    }
    const orderBy = order ? 'ORDER BY ' + shiftOrderBy(terms, 2).join(', ') : ''
    return {
      kind,
      table: T as MappedTable,
      list,
      where,
      orderExpr: firstOrder,
      ordCol,
      companion: `SELECT ${ref}.id AS __id${order ? `, ${ordExpr} AS __ord` : ''}${extra} FROM ${t}${alias ? ' ' + alias : ''} ${where} ${orderBy} ${limit}`,
    }
  }

  return { kind: 'unsupported', why: 'this query shape has no spatial mapping yet' }
}
