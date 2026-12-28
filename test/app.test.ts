import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { rename, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import type { State } from '../src/local'

const tmp = mkdtempSync(join(tmpdir(), 'photo-order-'))
const TOKEN = 'x'.repeat(64)
Object.assign(process.env, {
  SYNC_TOKEN: TOKEN, WA_NUMBER: '6281234567890', WATERMARK_TEXT: 'STUDIO <A&B>', PHOTO_DIR: join(tmp, 'photo'), DATA_DIR: join(tmp, 'data'),
})
const live = await import('../src/live')
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: live.app.fetch })
process.env.LIVE_URL = `http://127.0.0.1:${server.port}`
const local = await import('../src/local')
const { compress } = await import('../src/compress')
afterAll(() => { server.stop(true); rmSync(tmp, { recursive: true, force: true }) })

const json = (body: object, headers = {}) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } })
const state = async () => (await (await local.app.request('/api/state')).json()) as State
const createEvent = async (name: string) => (await (await local.app.request('/api/events', json({ name }))).json()).code as string
const login = async (code: string, ip = '1.1.1.1') => {
  const res = await live.app.request('/api/login', json({ code }, { 'x-forwarded-for': ip }))
  return { status: res.status, Cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' }
}
const noise = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 40 } } })

test('compress: 720p, maksimal 200 KB, ada watermark, orientasi benar', async () => {
  const path = join(tmp, 'noise.jpg')
  await noise(3000, 2000).withMetadata({ orientation: 6 }).jpeg().toFile(path)
  const { jpeg, width, height } = await compress(path, 'STUDIO')
  const meta = await sharp(jpeg).metadata()
  expect([meta.width, meta.height]).toEqual([720, 1080])
  expect([width, height]).toEqual([720, 1080])
  expect(jpeg.length).toBeLessThanOrEqual(200 * 1024)

  const flat = join(tmp, 'flat.png')
  await sharp({ create: { width: 1080, height: 720, channels: 3, background: '#888' } }).png().toFile(flat)
  expect((await sharp((await compress(flat, 'STUDIO')).jpeg).stats()).channels[0]!.stdev).toBeGreaterThan(5)
})

test('event -> folder -> live -> order -> dashboard', async () => {
  const code = await createEvent('Wisuda 2026 / ../x')
  const other = await createEvent('Event lain')
  expect(code).toMatch(/^\d{4}$/)
  const dir = (await state()).events.find((e) => e.code === code)!.folder
  expect(dir).toBe(join(tmp, 'photo', `wisuda-2026-x-${code}`))

  await noise(1200, 800).jpeg().toFile(join(dir, 'IMG 100% #1.jpg'))
  await noise(1200, 800).jpeg().toFile(join(dir, 'IMG_2.JPG'))
  await Bun.write(join(dir, 'rusak.jpg'), 'bukan foto')
  await Bun.write(join(dir, 'catatan.txt'), 'x')
  await local.sync()
  expect((await state()).events.find((e) => e.code === code)!.status).toEqual({ total: 3, synced: 2, skipped: 1, failed: ['rusak.jpg'], latest: ['rusak.jpg', 'IMG_2.JPG', 'IMG 100% #1.jpg'], error: '' })

  const thumb = async (file: string) => (await local.app.request(`/api/thumb/${code}/${encodeURIComponent(file)}`)).status
  expect(await thumb('IMG 100% #1.jpg')).toBe(200)
  await noise(100, 100).jpeg().toFile(join(tmp, 'photo', 'rahasia.jpg'))
  for (const file of ['rusak.jpg', 'catatan.txt', 'tidak-ada.jpg', '../rahasia.jpg']) expect(await thumb(file)).toBe(404)

  const { Cookie } = await login(code)
  const event = await (await live.app.request('/api/event', { headers: { Cookie } })).json()
  expect(event.photos.map((p: any) => p.file)).toEqual(['IMG 100% #1.jpg', 'IMG_2.JPG'])
  expect(event.photos[0]).toMatchObject({ width: 1080, height: 720 })
  const photo = `/api/photos/${event.photos[0].id}`
  expect((await live.app.request(photo, { headers: { Cookie } })).status).toBe(200)

  // Tanpa login atau dengan kode event lain, foto tidak terbuka dan tidak bisa dipesan.
  const stranger = (await login(other)).Cookie
  expect((await live.app.request(photo)).status).toBe(404)
  expect((await live.app.request(photo, { headers: { Cookie: stranger } })).status).toBe(404)
  const form = { name: 'Budi', phone: '0812-3456-7890', note: 'cetak 4R', photoIds: event.photos.map((p: any) => p.id) }
  expect((await live.app.request('/api/orders', json(form, { Cookie: stranger }))).status).toBe(409)
  expect((await live.app.request('/api/orders', json({ ...form, phone: '123' }, { Cookie }))).status).toBe(400)

  const receipt = await (await live.app.request('/api/orders', json(form, { Cookie }))).json()
  expect(receipt.nota).toContain('Jumlah foto: 2')
  expect(receipt.waUrl).toStartWith('https://wa.me/6281234567890?text=')
  await local.sync()
  await local.sync()
  const { orders } = await state()
  expect(orders).toHaveLength(1)
  expect(orders[0]).toMatchObject({ name: 'Budi', phone: '6281234567890', files: ['IMG 100% #1.jpg', 'IMG_2.JPG'] })

  // Hapus satu foto ikut hilang di live, tapi folder yang dikosongkan tidak menghapus semuanya.
  const liveCount = async () => (await (await live.app.request('/api/event', { headers: { Cookie } })).json()).photos.length
  await unlink(join(dir, 'IMG_2.JPG'))
  await local.sync()
  expect(await liveCount()).toBe(1)
  await rename(join(dir, 'IMG 100% #1.jpg'), join(tmp, 'arsip.jpg'))
  await unlink(join(dir, 'rusak.jpg'))
  await local.sync()
  expect(await liveCount()).toBe(1)
  expect((await state()).events.find((e) => e.code === code)!.status!.error).toContain('Folder kosong')
})

test('sync butuh token, cookie palsu ditolak, tebak kode dibatasi', async () => {
  expect((await live.app.request('/sync/orders')).status).toBe(401)
  const code = await createEvent('Tebak')
  await local.sync()
  expect((await live.app.request('/api/event', { headers: { Cookie: `event=${code}.palsu` } })).status).toBe(401)
  for (let i = 0; i < 10; i++) expect((await login('salah', '9.9.9.9')).status).toBe(401)
  expect((await login(code, '9.9.9.9')).status).toBe(429)
  expect((await login(code, '8.8.8.8')).status).toBe(200)
})
