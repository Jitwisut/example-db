/* =====================================================================
   sql-worker.js · SQLite ที่รันอยู่ใน Web Worker
   ---------------------------------------------------------------------
   ใช้ sql.js (SQLite ที่คอมไพล์เป็น WebAssembly) รันใน thread แยก
   หน้าเว็บจึงไม่ค้างแม้คำสั่ง SQL จะช้า

   worker นี้ "ไม่รู้จัก" ปราสาทเลย: หน้าเว็บส่ง SQL มา → worker รัน → ส่งแถวกลับ
   SQL ทุกคำสั่งที่เว็บใช้อยู่ใน queries.js และโฟลเดอร์ sql/

   มีฐานข้อมูล 2 ก้อนแยกกัน
     castle  เมืองลอยฟ้า (islands, buildings, residents, lanterns, routes)
     lab     ห้องทดลอง SQL injection (accounts, vault)
   ===================================================================== */

const SQLJS_URL = 'https://cdn.jsdelivr.net/npm/sql.js@1.10.3/dist/'
importScripts(SQLJS_URL + 'sql-wasm.js')

const sqlReady = initSqlJs({ locateFile: file => SQLJS_URL + file })
const databases = {}   // name → SQL.Database

const errorText = e => String(e?.message ?? e)

function getDatabase(name) {
  const db = databases[name]
  if (!db) throw new Error(`database "${name}" is not open`)
  return db
}

/* SELECT หนึ่งคำสั่ง (ใส่ค่าแทน ? ได้) → { columns, rows } */
function selectRows(db, sql, params = []) {
  const statement = db.prepare(sql)
  try {
    statement.bind(params)
    const columns = statement.getColumnNames()
    const rows = []
    while (statement.step()) rows.push(statement.get())
    return { columns, rows }
  } finally {
    statement.free()
  }
}

/* คำสั่งที่เขียนข้อมูล: INSERT / UPDATE / DELETE / REPLACE (มี WITH … นำหน้า หรือคอมเมนต์ก็ได้) */
const WRITE_SQL = /^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*(?:with\b[\s\S]*?\)\s*)?(?:insert|update|delete|replace)\b/i

/* มี transaction ค้างอยู่ไหม (BEGIN แล้วยังไม่ COMMIT / ROLLBACK) · เปิด BEGIN ซ้อนไม่ได้ = ค้างอยู่ */
function inTransaction(db) {
  try { db.exec('BEGIN'); db.exec('ROLLBACK'); return false }
  catch { return true }
}

/* SQL ที่ผู้ใช้พิมพ์ อาจมีหลายคำสั่งคั่นด้วย ; → รันทีละคำสั่ง เก็บผลของแต่ละคำสั่ง */
function runStatements(db, sql, maxRows) {
  const results = []
  try {
    for (const statement of db.iterateStatements(sql)) {
      const columns = statement.getColumnNames()
      const write = WRITE_SQL.test(statement.getSQL())

      // INSERT / UPDATE / DELETE / CREATE … : ไม่มีแถวคืน แต่นับจำนวนแถวที่เปลี่ยน
      if (columns.length === 0) {
        statement.step()
        results.push({ sql: statement.getSQL(), columns, rows: [], changes: db.getRowsModified(), write })
        continue
      }

      // SELECT (หรือ INSERT / UPDATE / DELETE … RETURNING) : อ่านแถว (ตัดที่ maxRows กันหน้าเว็บค้าง)
      const rows = []
      let truncated = false
      while (statement.step()) {
        if (rows.length >= maxRows) { truncated = true; if (!write) break; continue }   // คำสั่งเขียนต้องรันจนจบ
        rows.push(statement.get())
      }
      const result = { sql: statement.getSQL(), columns, rows, truncated }
      if (write) Object.assign(result, { changes: db.getRowsModified(), write })   // RETURNING ก็เปลี่ยนข้อมูล ต้องบันทึก
      results.push(result)
    }
    return { ok: true, results, inTransaction: inTransaction(db) }
  } catch (e) {
    return { ok: false, results, error: errorText(e), inTransaction: inTransaction(db) }
  }
}

/* ---------------------------------------------------------------------
   คำสั่งที่หน้าเว็บส่งมาได้ (type → ฟังก์ชัน)
   --------------------------------------------------------------------- */
const handlers = {

  /* เปิดฐานข้อมูล: จากไฟล์ .db (bytes) ถ้ามี ไม่งั้นสร้างใหม่จากสคริปต์ SQL (setupSql) */
  open({ name, bytes, setupSql }, SQL) {
    databases[name]?.close()
    delete databases[name]

    let source = 'seed', error = null
    if (bytes) {
      try {
        const db = new SQL.Database(new Uint8Array(bytes))
        db.exec('SELECT count(*) FROM sqlite_master')   // อ่านไม่ได้ = ไฟล์เสีย
        databases[name] = db
        source = 'file'
      } catch (e) {
        error = errorText(e)
        source = 'seed-fallback'
      }
    }
    if (!databases[name]) {
      databases[name] = new SQL.Database()
      databases[name].run(setupSql)
    }
    // ค่านี้ไม่ถูกเก็บในไฟล์ ต้องเปิดใหม่ทุกครั้ง
    databases[name].run('PRAGMA foreign_keys = ON;')
    return { source, error }
  },

  /* SQL ที่ผู้ใช้พิมพ์ (หลายคำสั่งได้) */
  run({ name, sql, maxRows = 400 }) {
    const started = performance.now()
    const result = runStatements(getDatabase(name), sql, maxRows)
    return { ...result, ms: performance.now() - started }
  },

  /* SELECT หนึ่งคำสั่ง พร้อมพารามิเตอร์ ? (prepared statement) */
  query({ name, sql, params }) {
    try {
      return { ok: true, ...selectRows(getDatabase(name), sql, params) }
    } catch (e) {
      return { ok: false, error: errorText(e) }
    }
  },

  /* ทั้งฐานข้อมูลเป็นไบต์ของไฟล์ SQLite (ไว้บันทึกลง castle.db) */
  export({ name }) {
    const db = getDatabase(name)
    // export() ปิดแล้วเปิด connection ใหม่ → transaction ที่ค้างอยู่จะถูก ROLLBACK เงียบ ๆ จึงไม่ยอม export
    if (inTransaction(db)) throw new Error('a transaction is still open (BEGIN without COMMIT) — run COMMIT to save or ROLLBACK to undo')
    const bytes = db.export()
    db.run('PRAGMA foreign_keys = ON;')   // export() เปิด connection ใหม่ ต้องเปิด FK อีกครั้ง
    return { bytes }
  },
}

self.onmessage = async ({ data }) => {
  const { id, type, ...args } = data
  let reply
  try {
    const SQL = await sqlReady
    if (!handlers[type]) throw new Error(`unknown message type "${type}"`)
    reply = await handlers[type](args, SQL)
  } catch (e) {
    reply = { fatal: errorText(e) }
  }
  self.postMessage({ ...reply, id })
}
