import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { Hono, type Context } from 'hono'
import { bearerAuth } from 'hono/bearer-auth'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'
import { need, syncToken } from './env'
import { nota, waLink, type Order } from './nota'
import page from '../web/live.html'

const TOKEN = syncToken()
const WA_NUMBER = need('WA_NUMBER')
if (!/^62\d{8,13}$/.test(WA_NUMBER)) throw new Error('WA_NUMBER harus format 62..., contoh 6281234567890')

const DATA_DIR = process.env.DATA_DIR || './data'
const PREVIEW_DIR = `${DATA_DIR}/preview`
mkdirSync(PREVIEW_DIR, { recursive: true })

const db = new Database(`${DATA_DIR}/live.db`)
db.run('PRAGMA journal_mode = WAL')
db.run('CREATE TABLE IF NOT EXISTS events (code TEXT PRIMARY KEY, name TEXT NOT NULL)')
db.run(`CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY, code TEXT NOT NULL, file TEXT NOT NULL, version TEXT NOT NULL)`)
// Database lama belum punya ukuran foto. Nilai awal 3:2 dipakai sampai fotonya dikirim ulang.
if (!db.query("SELECT 1 FROM pragma_table_info('photos') WHERE name = 'width'").get()) {
  db.run('ALTER TABLE photos ADD COLUMN width INTEGER NOT NULL DEFAULT 1080')
  db.run('ALTER TABLE photos ADD COLUMN height INTEGER NOT NULL DEFAULT 720')
}
db.run('CREATE INDEX IF NOT EXISTS photos_code ON photos (code, file)')
db.run(`CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, event TEXT NOT NULL, name TEXT NOT NULL,
  phone TEXT NOT NULL, note TEXT NOT NULL, files TEXT NOT NULL, created_at TEXT NOT NULL)`)

export const app = new Hono()
app.use(bodyLimit({ maxSize: 5 * 1024 * 1024 }))

// ---------- Sync, hanya untuk server lokal ----------

const photoId = (code: string, file: string) => new Bun.CryptoHasher('sha256').update(`${code}/${file}`).digest('hex')
const previewPath = (id: string) => `${PREVIEW_DIR}/${id}.jpg`

app.use('/sync/*', bearerAuth({ token: TOKEN }))

// Membalas daftar {nama file: versi} yang sudah ada di live, supaya lokal tahu apa yang kurang.
app.put('/sync/events/:code', async (c) => {
  const code = c.req.param('code')
  const { name } = await c.req.json<any>()
  if (!/^\d{4}$/.test(code) || typeof name !== 'string') return c.json({ error: 'Event tidak valid' }, 400)
  db.query('INSERT INTO events VALUES (?1, ?2) ON CONFLICT (code) DO UPDATE SET name = ?2').run(code, name)
  const photos = db.query('SELECT file, version FROM photos WHERE code = ?').all(code) as { file: string; version: string }[]
  return c.json(Object.fromEntries(photos.map((p) => [p.file, p.version])))
})

app.put('/sync/events/:code/photos/:file', async (c) => {
  const { code, file } = c.req.param()
  const width = Number(c.req.query('width'))
  const height = Number(c.req.query('height'))
  if (!(width > 0 && height > 0)) return c.json({ error: 'Ukuran foto tidak valid' }, 400)
  const id = photoId(code, file)
  await Bun.write(previewPath(id), await c.req.arrayBuffer())
  db.query(`INSERT INTO photos (id, code, file, version, width, height) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
    ON CONFLICT (id) DO UPDATE SET version = ?4, width = ?5, height = ?6`).run(
    id, code, file, c.req.query('version') ?? '', width, height)
  return c.json({ ok: true })
})

app.delete('/sync/events/:code/photos/:file', async (c) => {
  const id = photoId(c.req.param('code'), c.req.param('file'))
  db.query('DELETE FROM photos WHERE id = ?').run(id)
  await rm(previewPath(id), { force: true })
  return c.json({ ok: true })
})

app.get('/sync/orders', (c) => {
  const rows = db.query('SELECT * FROM orders WHERE id > ? ORDER BY id').all(Number(c.req.query('after')) || 0) as any[]
  return c.json(rows.map((o) => ({ ...o, files: JSON.parse(o.files) })))
})

// ---------- Customer ----------

const MAX_FAILS = 10
const FAIL_WINDOW = 60 * 60 * 1000
const fails = new Map<string, { count: number; until: number }>()

// Port ini hanya terjangkau reverse proxy (127.0.0.1, atau jaringan internal Docker), jadi entri terakhir selalu ditulis proxy kita sendiri.
const clientIp = (c: Context) => c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim() ?? 'local'

const currentEvent = async (c: Context) => {
  const code = await getSignedCookie(c, TOKEN, 'event')
  if (!code) return null
  return db.query('SELECT code, name FROM events WHERE code = ?').get(code) as { code: string; name: string } | null
}

app.post('/api/login', async (c) => {
  const ip = clientIp(c)
  for (const [key, f] of fails) if (f.until < Date.now()) fails.delete(key)
  const fail = fails.get(ip)
  if (fail && fail.count >= MAX_FAILS) return c.json({ error: 'Terlalu banyak kode salah. Coba lagi dalam 1 jam.' }, 429)

  const { code } = await c.req.json<any>().catch(() => ({}))
  if (typeof code !== 'string' || !db.query('SELECT 1 FROM events WHERE code = ?').get(code)) {
    fails.set(ip, { count: (fail?.count ?? 0) + 1, until: fail?.until ?? Date.now() + FAIL_WINDOW })
    return c.json({ error: 'Kode tidak ditemukan. Periksa lagi 4 angka dari fotografer.' }, 401)
  }
  await setSignedCookie(c, 'event', code, TOKEN, {
    httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 7 * 24 * 60 * 60,
  })
  return c.json({ ok: true })
})

app.post('/api/logout', (c) => {
  deleteCookie(c, 'event', { path: '/', secure: true })
  return c.json({ ok: true })
})

app.get('/api/event', async (c) => {
  const event = await currentEvent(c)
  if (!event) return c.json({ error: 'Masukkan kode event dulu.' }, 401)
  return c.json({ ...event, photos: db.query('SELECT id, file, version, width, height FROM photos WHERE code = ? ORDER BY file').all(event.code) })
})

app.get('/api/photos/:id', async (c) => {
  const event = await currentEvent(c)
  const photo = event && db.query('SELECT id FROM photos WHERE id = ? AND code = ?').get(c.req.param('id'), event.code) as { id: string } | null
  if (!photo) return c.notFound()
  return new Response(Bun.file(previewPath(photo.id)), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=604800' },
  })
})

app.post('/api/orders', async (c) => {
  const event = await currentEvent(c)
  if (!event) return c.json({ error: 'Sesi habis. Masukkan kode event lagi.' }, 401)

  const body = await c.req.json<any>().catch(() => ({}))
  const name = String(body.name ?? '').trim()
  const note = String(body.note ?? '').trim()
  const phone = String(body.phone ?? '').replace(/[\s+-]/g, '').replace(/^0/, '62')
  const ids = Array.isArray(body.photoIds) ? [...new Set(body.photoIds.map(String))] : []
  if (!name || name.length > 100) return c.json({ error: 'Isi nama, maksimal 100 huruf.' }, 400)
  if (!/^628\d{7,11}$/.test(phone)) return c.json({ error: 'Nomor WhatsApp belum benar. Contoh: 081234567890.' }, 400)
  if (note.length > 500) return c.json({ error: 'Catatan maksimal 500 huruf.' }, 400)
  if (!ids.length) return c.json({ error: 'Pilih minimal satu foto.' }, 400)

  const files = (db.query('SELECT file FROM photos WHERE code = ? AND id IN (SELECT value FROM json_each(?)) ORDER BY file')
    .all(event.code, JSON.stringify(ids)) as { file: string }[]).map((p) => p.file)
  if (files.length !== ids.length) return c.json({ error: 'Sebagian foto sudah tidak tersedia. Muat ulang halaman, lalu periksa pilihan Anda.' }, 409)

  const created_at = new Date().toISOString()
  const { lastInsertRowid } = db.query('INSERT INTO orders (code, event, name, phone, note, files, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(event.code, event.name, name, phone, note, JSON.stringify(files), created_at)
  const order: Order = { id: Number(lastInsertRowid), code: event.code, event: event.name, name, phone, note, files, created_at }
  const text = nota(order)
  return c.json({ nota: text, waUrl: waLink(WA_NUMBER, text) })
})

if (import.meta.main) {
  const server = Bun.serve({
    hostname: process.env.HOST || '127.0.0.1', port: Number(process.env.PORT) || 3000, routes: { '/': page }, fetch: app.fetch,
  })
  console.log(`Live jalan di ${server.url}`)
}
