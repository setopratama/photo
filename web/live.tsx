import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type TouchEvent } from 'react'
import { createRoot } from 'react-dom/client'

type Photo = { id: string; file: string; version: string; width: number; height: number }
type Event = { code: string; name: string; photos: Photo[] }
type Receipt = { nota: string; waUrl: string }

const src = (p: Photo) => `/api/photos/${p.id}?v=${encodeURIComponent(p.version)}`

async function post(path: string, body: object = {}) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('Koneksi terputus. Periksa internet Anda, lalu coba lagi.') })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? 'Server sedang bermasalah. Coba lagi sebentar.')
  return data
}

/** Lingkaran pensil lilin, seperti penanda foto terpilih di lembar kontak. */
const Mark = () => (
  <svg className="mark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <path pathLength="1" d="M61 8C30 2 5 21 5 50s21 46 47 44 44-20 43-47S71 7 36 13" />
  </svg>
)

function App() {
  const [event, setEvent] = useState<Event | null>()
  const [error, setError] = useState('')

  async function load() {
    try {
      const res = await fetch('/api/event')
      if (!res.ok && res.status !== 401) throw new Error()
      setEvent(res.ok ? await res.json() : null)
    } catch {
      setError('Foto belum bisa dimuat. Periksa internet Anda, lalu muat ulang halaman.')
    }
  }
  useEffect(() => { load() }, [])

  if (error) return <main className="envelope"><p className="inner" role="alert">{error}</p></main>
  if (event === undefined) return <main className="envelope"><p className="inner">Memuat…</p></main>
  if (event === null) return <Login onLogin={load} />
  return <Gallery key={event.code} event={event} onLogout={() => post('/api/logout').then(load, (e) => setError(e.message))} />
}

function Login({ onLogin }: { onLogin: () => Promise<void> }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function open(code: string) {
    setBusy(true)
    setError('')
    try {
      await post('/api/login', { code })
      await onLogin()
    } catch (e) {
      setError((e as Error).message)
      setCode('')
    }
    setBusy(false)
  }

  function type(value: string) {
    const digits = value.replace(/\D/g, '').slice(0, 4)
    setCode(digits)
    if (digits.length === 4) open(digits)
  }

  return (
    <main className="envelope">
      <h1 className="inner">Pilih foto Anda</h1>
      <div className="strip">
        <div className="frames" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => <span key={i} className={i === code.length ? 'next' : ''}>{code[i]}</span>)}
        </div>
        <input aria-label="Kode event, 4 angka" aria-describedby="code-help" inputMode="numeric" autoComplete="off" autoFocus
          value={code} readOnly={busy} onChange={(e) => type(e.target.value)} />
      </div>
      <div className="inner">
        <p id="code-help">{busy ? 'Membuka foto…' : 'Masukkan 4 angka kode event dari fotografer.'}</p>
        <p className="error" role="alert">{error}</p>
      </div>
    </main>
  )
}

function Gallery({ event, onLogout }: { event: Event; onLogout: () => void }) {
  const storageKey = `pilihan-${event.code}`
  const [selected, setSelected] = useState(() => {
    const saved: string[] = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return new Set(saved.filter((id) => event.photos.some((p) => p.id === id)))
  })
  // Isi tab "Pilihan" dibekukan saat dibuka, supaya foto yang batal dipilih tidak langsung hilang dan bisa dipilih lagi.
  const [picks, setPicks] = useState<Photo[] | null>(null)
  const [zoom, setZoom] = useState(0)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const viewerRef = useRef<HTMLDialogElement>(null)
  const orderRef = useRef<HTMLDialogElement>(null)

  useEffect(() => { localStorage.setItem(storageKey, JSON.stringify([...selected])) }, [selected])

  const chosen = event.photos.filter((p) => selected.has(p.id))
  const photos = picks ?? event.photos
  const latest = [...selected].slice(-3).map((id) => event.photos.find((p) => p.id === id)!)

  function toggle(id: string) {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    setSelected(next)
  }

  function zoomIn(index: number) {
    setZoom(index)
    viewerRef.current?.showModal()
    viewerRef.current?.querySelector<HTMLElement>('.pick')?.focus()
  }

  if (receipt) {
    return (
      <main className="envelope">
        <div className="inner">
          <h1>Order tersimpan</h1>
          <p>Kirim nota ini lewat WhatsApp supaya kami bisa mengatur pembayaran.</p>
          <p className="nota">{receipt.nota.replaceAll('*', '')}</p>
          <a className="button" href={receipt.waUrl} target="_blank" rel="noreferrer">Kirim nota lewat WhatsApp</a>
          <button className="quiet" onClick={() => setReceipt(null)}>Kembali ke foto</button>
        </div>
      </main>
    )
  }

  return (
    <>
      <header className="top">
        <h1>{event.name}</h1>
        <button className="quiet" onClick={onLogout}>Ganti event</button>
      </header>

      {event.photos.length === 0 ? <p className="empty">Foto event ini belum tersedia. Buka lagi halaman ini nanti.</p> : (
        <div className="tabs">
          <button aria-pressed={!picks} onClick={() => setPicks(null)}>Semua {event.photos.length}</button>
          <button aria-pressed={!!picks} onClick={() => setPicks(chosen)}>Pilihan {selected.size}</button>
        </div>
      )}
      {picks?.length === 0 && <p className="empty">Belum ada foto yang dipilih. Buka Semua, lalu ketuk foto yang Anda suka.</p>}

      {/* shortcut: grid memakai file preview 200 KB langsung, buat thumbnail kecil kalau event ribuan foto terasa berat di HP */}
      <ul className="sheet">
        {photos.map((p, i) => (
          <li key={p.id}>
            <label>
              <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Pilih ${p.file}`} />
              <img src={src(p)} alt="" loading="lazy" />
              <Mark />
            </label>
            <div className="caption">
              <span title={p.file}>{p.file}</span>
              <button className="expand" aria-label={`Perbesar ${p.file}`} onClick={() => zoomIn(i)}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2H14v4.5M14 2 9.5 6.5M6.5 14H2V9.5M2 14l4.5-4.5" /></svg>
              </button>
            </div>
          </li>
        ))}
      </ul>

      {selected.size > 0 && (
        <div className="orderbar">
          <div className="peek" aria-hidden="true">{latest.map((p) => <img key={p.id} src={src(p)} alt="" />)}</div>
          <strong aria-live="polite">{selected.size} foto dipilih</strong>
          <button onClick={() => orderRef.current?.showModal()}>Pesan foto</button>
        </div>
      )}

      <dialog ref={viewerRef} className="viewer" aria-label="Foto diperbesar">
        {photos[zoom] && (
          <Viewer photos={photos} index={zoom} onIndex={setZoom} selected={selected.has(photos[zoom].id)}
            onToggle={() => toggle(photos[zoom]!.id)} onClose={() => viewerRef.current?.close()} />
        )}
      </dialog>

      <dialog ref={orderRef} className="sheet-dialog" aria-labelledby="order-title">
        <OrderForm photos={chosen} onCancel={() => orderRef.current?.close()}
          onDone={(r) => { orderRef.current?.close(); setSelected(new Set()); setPicks(null); setReceipt(r); scrollTo(0, 0) }} />
      </dialog>
    </>
  )
}

function Viewer({ photos, index, onIndex, selected, onToggle, onClose }: {
  photos: Photo[]; index: number; onIndex: (i: number) => void; selected: boolean; onToggle: () => void; onClose: () => void
}) {
  const photo = photos[index]!
  const touchX = useRef(0)
  const go = (step: number) => { if (photos[index + step]) onIndex(index + step) }

  function swipe(e: TouchEvent) {
    const moved = e.changedTouches[0]!.clientX - touchX.current
    if (Math.abs(moved) > 50) go(moved < 0 ? 1 : -1)
  }

  return (
    <div className="viewer-body" onKeyDown={(e) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1) }}>
      <div className="viewer-top">
        <span>{photo.file}</span>
        <span>{index + 1} dari {photos.length}</span>
        <button className="quiet" onClick={onClose}>Tutup</button>
      </div>
      <div className="viewer-photo" onTouchStart={(e) => { touchX.current = e.touches[0]!.clientX }} onTouchEnd={swipe}>
        <figure key={photo.id} className={selected ? 'selected' : ''} style={{ '--ratio': photo.width / photo.height } as CSSProperties}>
          <img src={src(photo)} alt={`Foto ${photo.file}`} />
          <Mark />
        </figure>
      </div>
      <div className="viewer-actions">
        <button className="quiet" aria-disabled={index === 0} onClick={() => go(-1)}>Sebelumnya</button>
        <button className="pick" onClick={onToggle}>{selected ? 'Batal pilih' : 'Pilih foto'}</button>
        <button className="quiet" aria-disabled={index === photos.length - 1} onClick={() => go(1)}>Berikutnya</button>
      </div>
    </div>
  )
}

function OrderForm({ photos, onCancel, onDone }: { photos: Photo[]; onCancel: () => void; onDone: (r: Receipt) => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = Object.fromEntries(new FormData(e.currentTarget))
    setBusy(true)
    try {
      onDone(await post('/api/orders', { ...form, photoIds: photos.map((p) => p.id) }))
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <h2 id="order-title">Pesan {photos.length} foto</h2>
      <div className="thumbs">{photos.map((p) => <img key={p.id} src={src(p)} alt="" loading="lazy" />)}</div>
      <label>Nama<input name="name" required maxLength={100} autoComplete="name" /></label>
      <label>Nomor WhatsApp<input name="phone" type="tel" required placeholder="081234567890" autoComplete="tel" /></label>
      <label>Catatan (boleh kosong)<textarea name="note" maxLength={500} rows={2} placeholder="Misalnya ukuran cetak" /></label>
      <p className="error" role="alert">{error}</p>
      <button disabled={busy}>{busy ? 'Menyimpan…' : 'Pesan foto'}</button>
      <button type="button" className="quiet" onClick={onCancel}>Kembali memilih</button>
    </form>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
