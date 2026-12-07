/* =====================================================================
   database.js · ตัวกลางระหว่างหน้าเว็บกับ SQLite (Self-hosted Module Worker)
   ===================================================================== */
import {
  CASTLE_SETUP_FILES, TABLES, selectWholeTable,
  LAB_SETUP, LOGIN_PROTECTED, buildVulnerableLogin, LAB_SECRET_VALUES,
} from './queries.js'

const USER_QUERY_TIMEOUT_MS = 5000

class WorkerConnection {
  constructor() {
    this.nextId = 0
    this.waiting = new Map()   // id → { resolve, reject, timer }
    this.onRestart = null
    this.start()
  }

  start() {
    this.worker = new Worker(new URL('./sql-worker.js', import.meta.url), { type: 'module' })
    this.worker.onmessage = ({ data }) => this.receive(data)
    this.worker.onerror = e => this.failAll(new Error('SQLite worker failed to load: ' + (e.message || 'worker error')))
  }

  receive(reply) {
    if (!reply || typeof reply !== 'object') return
    const call = this.waiting.get(reply.id)
    if (!call) return
    clearTimeout(call.timer)
    this.waiting.delete(reply.id)
    if (reply.fatal) call.reject(new Error(reply.fatal))
    else call.resolve(reply)
  }

  failAll(error) {
    for (const call of this.waiting.values()) { clearTimeout(call.timer); call.reject(error) }
    this.waiting.clear()
  }

  restart() {
    this.worker.terminate()
    this.failAll(new Error('timeout'))
    this.start()
    this.onRestart?.()
  }

  send(type, args = {}, timeoutMs = USER_QUERY_TIMEOUT_MS) {
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.restart(), timeoutMs)
      this.waiting.set(id, { resolve, reject, timer })
      this.worker.postMessage({ type, id, ...args })
    })
  }
}

const connection = new WorkerConnection()

async function loadSqlFiles(paths) {
  const texts = await Promise.all(paths.map(async path => {
    const response = await fetch(path, { cache: 'no-store' })
    if (!response.ok) throw new Error(`cannot load ${path} (HTTP ${response.status})`)
    return response.text()
  }))
  return texts.join('\n')
}

export const castleDb = {
  name: 'castle',

  set onRestart(callback) { connection.onRestart = callback },

  async open({ bytes = null, timeoutMs } = {}) {
    const setupSql = await loadSqlFiles(CASTLE_SETUP_FILES)
    return connection.send('open', { name: this.name, bytes, setupSql }, timeoutMs)
  },

  reset() {
    return this.open()
  },

  run(sql) {
    return connection.send('run', { name: this.name, sql })
  },

  query(sql, params = []) {
    return connection.send('query', { name: this.name, sql, params })
  },

  async snapshot() {
    const snapshot = {}
    for (const table of TABLES) {
      const result = await this.query(selectWholeTable(table))
      snapshot[table] = result.ok ? rowsToObjects(result) : []
    }
    return snapshot
  },

  async exportFile() {
    const { bytes } = await connection.send('export', { name: this.name })
    return bytes
  },
}

export const lab = {
  name: 'lab',

  reset() {
    return connection.send('open', { name: this.name, setupSql: LAB_SETUP })
  },

  async loginVulnerable(username, password) {
    const sql = buildVulnerableLogin(username, password)
    const { ok, error, results } = await connection.send('run', { name: this.name, sql, maxRows: 50 })
    const firstSelect = results.find(result => result.columns.length > 0)
    return {
      sql, ok, error,
      statements: results.map(result => result.sql),
      columns: firstSelect?.columns ?? [],
      rows: firstSelect?.rows ?? [],
      secrets: await this.secretValues(),
    }
  },

  async loginProtected(username, password) {
    const result = await connection.send('query', { name: this.name, sql: LOGIN_PROTECTED, params: [username, password] })
    return { sql: LOGIN_PROTECTED, ...result, rows: result.rows ?? [], columns: result.columns ?? [], secrets: await this.secretValues() }
  },

  async secretValues() {
    const result = await connection.send('query', { name: this.name, sql: LAB_SECRET_VALUES })
    return result.ok ? result.rows.map(([value]) => String(value)) : []
  },
}

function rowsToObjects({ columns, rows }) {
  return rows.map(row => Object.fromEntries(columns.map((column, i) => [column, row[i]])))
}
