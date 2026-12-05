/// <reference lib="webworker" />
import initSqlJs, { type Database } from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import {
  appendActionLog,
  createDbFromSnapshot,
  createDbFromTemplate,
  execUiMutation,
  inTransaction,
  queryOnce,
  readActionLog,
  readSchemaInfo,
  readSnapshot,
  replayActionLog,
  runGuardedStatements,
  runStatements,
} from './engine'
import type { ActionLogRow, SqlParam, TemplateId, WorldSnapshot } from './types'

const sqlReady = initSqlJs({ locateFile: () => wasmUrl })

let db: Database | null = null
let baseTemplate: TemplateId | WorldSnapshot = 'starter_keep'
let redoStack: ActionLogRow[] = []

function currentSnapshot(database: Database): WorldSnapshot {
  const state = readSnapshot(database)
  if (typeof baseTemplate !== 'string') state.replayBase = baseTemplate
  return state
}

function ensureDb(): Database {
  if (!db) throw new Error('SQLite database is not initialized')
  return db
}

type WorkerRequest =
  | { id: number; type: 'openTemplate'; templateId: TemplateId }
  | { id: number; type: 'openSnapshot'; snapshot: WorldSnapshot; actionLog: ActionLogRow[] }
  | { id: number; type: 'uiMutation'; sql: string; params: SqlParam[]; summary: string }
  | {
      id: number
      type: 'runSql'
      sql: string
      companion?: string
      source?: ActionLogRow['source']
      summary?: string
      skipLog?: boolean
      unlockedItems?: string[]
    }
  | { id: number; type: 'query'; sql: string; params?: SqlParam[] }
  | { id: number; type: 'undo' }
  | { id: number; type: 'redo' }
  | { id: number; type: 'replay'; stepCount: number }
  | { id: number; type: 'schema' }
  | { id: number; type: 'exportBytes' }

async function handle(req: WorkerRequest) {
  const SQL = await sqlReady

  switch (req.type) {
    case 'openTemplate': {
      db?.close()
      baseTemplate = req.templateId
      redoStack = []
      db = createDbFromTemplate(SQL, req.templateId)
      return {
        ok: true,
        snapshot: currentSnapshot(db),
        actionLog: readActionLog(db),
        canUndo: false,
        canRedo: false,
      }
    }

    case 'openSnapshot': {
      db?.close()
      const { replayBase, ...opened } = req.snapshot
      baseTemplate = replayBase ?? (req.actionLog.length ? opened.meta.template : opened)
      redoStack = []
      db = createDbFromSnapshot(SQL, req.snapshot, req.actionLog)
      return {
        ok: true,
        snapshot: currentSnapshot(db),
        actionLog: readActionLog(db),
        canUndo: req.actionLog.length > 0,
        canRedo: false,
      }
    }

    case 'uiMutation': {
      const cur = ensureDb()
      const res = execUiMutation(cur, req.sql, req.params, req.summary)
      if (res.ok) redoStack = []
      const actionLog = readActionLog(cur)
      return {
        ...res,
        snapshot: currentSnapshot(cur),
        actionLog,
        canUndo: actionLog.length > 0,
        canRedo: redoStack.length > 0,
      }
    }

    case 'runSql': {
      const cur = ensureDb()
      const guarded = runGuardedStatements(SQL, cur, req.sql, req.unlockedItems)
      db = guarded.db
      const run = guarded.run
      const comp = run.ok && req.companion ? queryOnce(db, req.companion) : null
      const wrote = run.results.some((r) => r.write || (r.changes ?? 0) > 0)
      if (run.ok && wrote && !run.inTransaction && !req.skipLog) {
        appendActionLog(
          db,
          req.source ?? 'sql',
          req.summary ?? 'SQL Rune Command',
          req.sql.trim(),
        )
        redoStack = []
      }
      const actionLog = readActionLog(db)
      return {
        ok: run.ok,
        run,
        companion: comp,
        snapshot: currentSnapshot(db),
        actionLog,
        canUndo: actionLog.length > 0,
        canRedo: redoStack.length > 0,
      }
    }

    case 'query': {
      const cur = ensureDb()
      return queryOnce(cur, req.sql, req.params ?? [])
    }

    case 'undo': {
      const cur = ensureDb()
      const log = readActionLog(cur)
      if (log.length === 0) {
        return {
          ok: false,
          snapshot: currentSnapshot(cur),
          actionLog: log,
          canUndo: false,
          canRedo: redoStack.length > 0,
        }
      }
      const popped = log[log.length - 1]
      const remaining = log.slice(0, -1)
      redoStack.push(popped)
      const nextSnap = replayActionLog(SQL, baseTemplate, remaining, remaining.length)
      cur.close()
      db = createDbFromSnapshot(SQL, nextSnap, remaining)
      return {
        ok: true,
        undone: popped.summary,
        snapshot: currentSnapshot(db),
        actionLog: readActionLog(db),
        canUndo: remaining.length > 0,
        canRedo: redoStack.length > 0,
      }
    }

    case 'redo': {
      const cur = ensureDb()
      const nextEntry = redoStack.pop()
      if (!nextEntry) {
        const log = readActionLog(cur)
        return {
          ok: false,
          snapshot: currentSnapshot(cur),
          actionLog: log,
          canUndo: log.length > 0,
          canRedo: false,
        }
      }
      const run = runStatements(cur, nextEntry.sql_text)
      if (run.ok) {
        appendActionLog(cur, nextEntry.source, nextEntry.summary, nextEntry.sql_text)
      }
      const actionLog = readActionLog(cur)
      return {
        ok: run.ok,
        redone: nextEntry.summary,
        snapshot: currentSnapshot(cur),
        actionLog,
        canUndo: actionLog.length > 0,
        canRedo: redoStack.length > 0,
      }
    }

    case 'replay': {
      const cur = ensureDb()
      const log = readActionLog(cur)
      const snapshot = replayActionLog(SQL, baseTemplate, log, req.stepCount)
      return { ok: true, snapshot, totalSteps: log.length, stepCount: req.stepCount }
    }

    case 'schema': {
      const cur = ensureDb()
      return { ok: true, tables: readSchemaInfo(cur) }
    }

    case 'exportBytes': {
      const cur = ensureDb()
      if (inTransaction(cur)) {
        throw new Error('Transaction still open — run COMMIT or ROLLBACK before exporting')
      }
      const bytes = cur.export()
      cur.run('PRAGMA foreign_keys = ON;')
      return { ok: true, bytes }
    }
  }
}

let queue = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  queue = queue.then(async () => {
    try {
      const reply = await handle(data)
      self.postMessage({ id: data.id, ...reply })
    } catch (err) {
      self.postMessage({
        id: data.id,
        fatal: err instanceof Error ? err.message : String(err),
      })
    }
  })
}
