/// <reference lib="webworker" />
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js'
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
} from './engine'
import type { ActionLogRow, SqlParam, TemplateId, WorldSnapshot } from './types'

let sqlReadyPromise: Promise<SqlJsStatic> | null = null

function getSql(): Promise<SqlJsStatic> {
  if (!sqlReadyPromise) {
    sqlReadyPromise = initSqlJs({ locateFile: () => wasmUrl }).catch((err) => {
      sqlReadyPromise = null
      throw err
    })
  }
  return sqlReadyPromise
}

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
  | { id: number; type: 'redo'; unlockedItems?: string[] }
  | { id: number; type: 'replay'; stepCount: number }
  | { id: number; type: 'schema' }
  | { id: number; type: 'exportBytes' }

async function handle(req: WorkerRequest) {
  const SQL = await getSql()

  switch (req.type) {
    case 'openTemplate': {
      db?.close()
      db = null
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
      db = null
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
        inTransaction: inTransaction(cur),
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
      const nextSnap = replayActionLog(SQL, baseTemplate, remaining, remaining.length)
      const nextDb = createDbFromSnapshot(SQL, nextSnap, remaining)
      cur.close()
      db = nextDb
      redoStack.push(popped)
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
      const nextEntry = redoStack[redoStack.length - 1]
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
      const prevSnapshot = currentSnapshot(cur)
      const prevLog = readActionLog(cur)
      const guarded = runGuardedStatements(SQL, cur, nextEntry.sql_text, req.unlockedItems)
      db = guarded.db
      const run = guarded.run
      if (run.ok) {
        redoStack.pop()
        appendActionLog(db, nextEntry.source, nextEntry.summary, nextEntry.sql_text)
      } else {
        // Restore pre-redo state so a partial multi-statement failure never leaves half-committed writes
        const restored = createDbFromSnapshot(SQL, prevSnapshot, prevLog)
        db.close()
        db = restored
      }
      const actionLog = readActionLog(db)
      return {
        ok: run.ok,
        inTransaction: inTransaction(db),
        error: run.error,
        redone: run.ok ? nextEntry.summary : undefined,
        snapshot: currentSnapshot(db),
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
  if (!data || typeof data.id !== 'number' || typeof data.type !== 'string') {
    return
  }
  const req = data
  queue = queue
    .then(async () => {
      try {
        const reply = await handle(req)
        self.postMessage({ id: req.id, ...reply })
      } catch (err) {
        self.postMessage({
          id: req.id,
          fatal: err instanceof Error ? err.message : String(err),
        })
      }
    })
    .catch(() => {
      // Never allow queue rejection to permanently deadlock subsequent messages
    })
}
