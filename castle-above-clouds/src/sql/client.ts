import type {
  ActionLogRow,
  QueryResult,
  RunResult,
  SqlParam,
  TableSchemaInfo,
  TemplateId,
  WorldSnapshot,
} from './types'

const TIMEOUT_MS = 5000

export interface MutationReply {
  ok: boolean
  error?: string
  lastInsertId?: number
  sqlText: string
  logEntry?: ActionLogRow
  snapshot: WorldSnapshot
  actionLog: ActionLogRow[]
  canUndo: boolean
  canRedo: boolean
}

export interface RunSqlReply {
  ok: boolean
  run: RunResult
  companion: QueryResult | null
  snapshot: WorldSnapshot
  actionLog: ActionLogRow[]
  canUndo: boolean
  canRedo: boolean
}

export interface OpenReply {
  ok: boolean
  snapshot: WorldSnapshot
  actionLog: ActionLogRow[]
  canUndo: boolean
  canRedo: boolean
}

export class CastleDbClient {
  private worker!: Worker
  private nextId = 0
  private pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
  >()
  private checkpoint?: { snapshot: WorldSnapshot; actionLog: ActionLogRow[] }

  constructor() {
    this.start()
  }

  private start() {
    this.worker = new Worker(new URL('./sql.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = ({ data }) => {
      const entry = this.pending.get(data.id)
      if (!entry) return
      clearTimeout(entry.timer)
      this.pending.delete(data.id)
      if (data.fatal) entry.reject(new Error(data.fatal))
      else {
        if (data.snapshot && data.actionLog && !data.run?.inTransaction) {
          this.checkpoint = { snapshot: data.snapshot, actionLog: data.actionLog }
        }
        entry.resolve(data)
      }
    }
    this.worker.onerror = (e) => {
      this.failAll(new Error('SQLite worker error: ' + (e.message || 'unknown')))
    }
  }

  private failAll(err: Error) {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(err)
    }
    this.pending.clear()
  }

  private restart() {
    this.worker.terminate()
    this.failAll(new Error('SQL query timed out (> 5s)'))
    this.start()
    // Restore the last committed scene before accepting subsequent requests.
    if (this.checkpoint) {
      this.worker.postMessage({ id: ++this.nextId, type: 'openSnapshot', ...this.checkpoint })
    }
  }

  private send<T>(payload: Record<string, unknown>, timeoutMs = TIMEOUT_MS): Promise<T> {
    const id = ++this.nextId
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => this.restart(), timeoutMs)
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      this.worker.postMessage({ id, ...payload })
    })
  }

  openTemplate(templateId: TemplateId = 'starter_keep'): Promise<OpenReply> {
    return this.send({ type: 'openTemplate', templateId }, 25000)
  }

  openSnapshot(snapshot: WorldSnapshot, actionLog: ActionLogRow[] = []): Promise<OpenReply> {
    return this.send({ type: 'openSnapshot', snapshot, actionLog }, 25000)
  }

  uiMutation(sql: string, params: SqlParam[], summary: string): Promise<MutationReply> {
    return this.send({ type: 'uiMutation', sql, params, summary })
  }

  runSql(
    sql: string,
    companion?: string,
    opts?: { source?: ActionLogRow['source']; summary?: string; skipLog?: boolean; unlockedItems?: readonly string[] },
  ): Promise<RunSqlReply> {
    return this.send({
      type: 'runSql',
      sql,
      companion,
      source: opts?.source,
      summary: opts?.summary,
      skipLog: opts?.skipLog,
      unlockedItems: opts?.unlockedItems ? [...opts.unlockedItems] : undefined,
    })
  }

  query(sql: string, params: SqlParam[] = []): Promise<QueryResult> {
    return this.send({ type: 'query', sql, params })
  }

  undo(): Promise<OpenReply & { undone?: string }> {
    return this.send({ type: 'undo' })
  }

  redo(): Promise<OpenReply & { redone?: string }> {
    return this.send({ type: 'redo' })
  }

  replay(stepCount: number): Promise<{ ok: boolean; snapshot: WorldSnapshot; totalSteps: number; stepCount: number }> {
    return this.send({ type: 'replay', stepCount })
  }

  schema(): Promise<{ ok: boolean; tables: TableSchemaInfo[] }> {
    return this.send({ type: 'schema' })
  }

  async exportBytes(): Promise<Uint8Array> {
    const res = await this.send<{ ok: boolean; bytes: Uint8Array }>({ type: 'exportBytes' })
    return res.bytes
  }

  dispose() {
    this.worker.terminate()
    this.failAll(new Error('Disposed'))
  }
}
