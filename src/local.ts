import { Database } from 'bun:sqlite'
import { randomInt } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { mkdir, readdir, stat } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { compress, thumbnail } from './compress'
import { need, syncToken } from './env'
import type { Order } from './nota'
import page from '../web/local.html'

const TOKEN = syncToken()
const LIVE_URL = need('LIVE_URL').replace(/\/+$/, '')
if (!/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:|$))/.test(LIVE_URL)) throw new Error('LIVE_URL harus https:// supaya token tidak bocor')
const WATERMARK = need('WATERMARK_TEXT')
const PHOTO_DIR = resolve(process.env.PHOTO_DIR || './photo')
const DATA_DIR = process.env.DATA_DIR || './data'
mkdirSync(DATA_DIR, { recursive: true })

const db = new Database(`${DATA_DIR}/local.db`)
db.run('PRAGMA journal_mode = WAL')
db.run(`CREATE TABLE IF NOT EXISTS events (
  code TEXT PRIMARY KEY, name TEXT NOT NULL, folder TEXT NOT NULL, created_at TEXT NOT NULL)`)
db.run('CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, json TEXT NOT NULL)')

type Event = { code: string; name: string; folder: string; created_at: string }
export type Status = { total: number; synced: number; skipped: number; failed: string[]; latest: string[]; error: string }
export type State = { liveUrl: string; error: string; events: (Event & { status?: Status })[]; orders: Order[] }

const IMAGE = /\.(jpe?g|png|webp|tiff?)$/i
const status = new Map<string, Status>()
const lastSynced = new Map<string, string>()
let connectionError = ''

const events = () => db.query('SELECT * FROM events ORDER BY created_at DESC').all() as Event[]

// ---------- Sync ----------

async function live(method: string, path: string, body?: BodyInit) {
  const res = await fetch(LIVE_URL + path, {
    method, body, headers: { Authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(60_000),
  })
  if (!res.ok) throw new Error(`Live menjawab ${res.status} untuk ${method} ${path}`)
  return res.json()
}

async function pullOrders() {
  // shortcut: kalau live.db di VPS dibuat ulang dari nol, nomor order mulai dari 1 lagi dan order baru terlewat; pulihkan live.db dari backup
  const { last } = db.query('SELECT COALESCE(MAX(id), 0) AS last FROM orders').get() as { last: number }
  for (const order of (await live('GET', `/sync/orders?after=${last}`)) as Order[])
    db.query('INSERT OR IGNORE INTO orders VALUES (?, ?)').run(order.id, JSON.stringify(order))
}

async function syncEvent(ev: Event) {
  const dir = join(PHOTO_DIR, ev.folder)
  const st: Status = status.get(ev.code) ?? { total: 0, synced: 0, skipped: 0, failed: [], latest: [], error: '' }
  status.set(ev.code, st)
  try {
    const files = new Map<string, string>()
    let skipped = 0
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      if (!entry.isFile() || !IMAGE.test(entry.name)) { skipped++; continue }
      const s = await stat(join(dir, entry.name))
      // Teks watermark ikut jadi versi: kalau diganti di .env, semua foto diproses ulang.
      // "v2" = kiriman yang menyertakan ukuran foto.
      files.set(entry.name, `v2-${s.size}-${s.mtimeMs}-${WATERMARK}`)
    }
    st.total = files.size
    st.skipped = skipped
    st.latest = [...files.keys()].sort().slice(-12).reverse()

    const snapshot = JSON.stringify([...files])
    if (lastSynced.get(ev.code) === snapshot) { st.error = ''; return }

    const remote = (await live('PUT', `/sync/events/${ev.code}`, JSON.stringify({ name: ev.name }))) as Record<string, string>
    const remoteFiles = Object.keys(remote)
    // Folder yang mendadak kosong lebih mungkin karena dipindah ke arsip daripada sengaja menghapus semuanya.
    if (!files.size && remoteFiles.length) throw new Error(`Folder kosong. ${remoteFiles.length} foto di live dibiarkan.`)

    const photoUrl = (file: string) => `/sync/events/${ev.code}/photos/${encodeURIComponent(file)}`
    for (const file of remoteFiles) if (!files.has(file)) await live('DELETE', photoUrl(file))

    st.failed = []
    st.synced = [...files].filter(([file, version]) => remote[file] === version).length
    for (const [file, version] of files) {
      if (remote[file] === version) continue
      let preview: Awaited<ReturnType<typeof compress>>
      try {
        preview = await compress(join(dir, file), WATERMARK)
      } catch (e) {
        console.error(`${ev.folder}/${file}: ${(e as Error).message}`)
        st.failed.push(file)
        continue
      }
      const { jpeg, width, height } = preview
      await live('PUT', `${photoUrl(file)}?${new URLSearchParams({ version, width: `${width}`, height: `${height}` })}`, new Uint8Array(jpeg))
      st.synced++
    }
    lastSynced.set(ev.code, snapshot)
    st.error = ''
  } catch (e) {
    console.error(`${ev.folder}: ${(e as Error).message}`)
    st.error = (e as any).code === 'ENOENT' ? `Folder atau file tidak ditemukan di ${dir}` : (e as Error).message
  }
}

export async function sync() {
  try {
    await pullOrders()
    connectionError = ''
  } catch (e) {
    connectionError = `Tidak bisa terhubung ke live: ${(e as Error).message}`
    return
  }
  for (const ev of events()) await syncEvent(ev)
}

// ---------- Dashboard ----------

export const app = new Hono()
app.use(csrf())

app.get('/api/state', (c) =>
  c.json({
    liveUrl: LIVE_URL,
    error: connectionError,
    events: events().map((ev) => ({ ...ev, folder: join(PHOTO_DIR, ev.folder), status: status.get(ev.code) })),
    orders: (db.query('SELECT json FROM orders ORDER BY id DESC').all() as { json: string }[]).map((o) => JSON.parse(o.json)),
  } satisfies State))

app.get('/api/thumb/:code/:file', async (c) => {
  const { code, file } = c.req.param()
  const ev = db.query('SELECT folder FROM events WHERE code = ?').get(code) as { folder: string } | null
  if (!ev || file !== basename(file) || !IMAGE.test(file)) return c.notFound()
  try {
    const jpeg = await thumbnail(join(PHOTO_DIR, ev.folder, file))
    return c.body(new Uint8Array(jpeg), 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' })
  } catch {
    return c.notFound()
  }
})

app.post('/api/events', async (c) => {
  const body = await c.req.json<any>().catch(() => ({}))
  const name = String(body.name ?? '').trim()
  if (!name || name.length > 100) return c.json({ error: 'Isi nama event, maksimal 100 huruf.' }, 400)

  // shortcut: kode 4 digit cukup untuk 10.000 event, tambah digit sebelum mendekati itu
  let code: string
  do code = String(randomInt(10_000)).padStart(4, '0')
  while (db.query('SELECT 1 FROM events WHERE code = ?').get(code))

  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const folder = [slug, code].filter(Boolean).join('-')
  await mkdir(join(PHOTO_DIR, folder), { recursive: true })
  db.query('INSERT INTO events VALUES (?, ?, ?, ?)').run(code, name, folder, new Date().toISOString())
  return c.json({ code }, 201)
})

if (import.meta.main) {
  // Dashboard tanpa login, jadi hanya bisa dibuka dari komputer ini.
  const server = Bun.serve({
    hostname: '127.0.0.1', port: Number(process.env.PORT) || 4000, routes: { '/': page }, fetch: app.fetch,
  })
  console.log(`Dashboard jalan di ${server.url}`)
  while (true) {
    await sync()
    await Bun.sleep(10_000)
  }
}
