import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'

type Photo = { id: string; file: string; version: string }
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

  if (error) return <main className="envelope"><p role="alert">{error}</p></main>
  if (event === undefined) return <main className="envelope"><p>Memuat…</p></main>
  if (event === null) return <Login onLogin={load} />
  return <Gallery key={event.code} event={event} onLogout={() => post('/api/logout').then(load, (e) => setError(e.message))} />
}

function Login({ onLogin }: { onLogin: () => Promise<void> }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const code = new FormData(e.currentTarget).get('code')
    setBusy(true)
    try {
      await post('/api/login', { code })
      await onLogin()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <main className="envelope">
      <form onSubmit={submit}>
        <h1>Pilih foto Anda</h1>
        <label htmlFor="code">Kode event, 4 angka dari fotografer</label>
        <input id="code" name="code" className="code" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required
          autoComplete="off" autoFocus title="4 angka" aria-describedby="login-error" />
        <p id="login-error" className="error" role="alert">{error}</p>
        <button disabled={busy}>{busy ? 'Membuka…' : 'Buka foto'}</button>
      </form>
    </main>
  )
}

function Gallery({ event, onLogout }: { event: Event; onLogout: () => void }) {
  const storageKey = `pilihan-${event.code}`
  const [selected, setSelected] = useState(() => {
    const saved: string[] = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return new Set(saved.filter((id) => event.photos.some((p) => p.id === id)))
  })
  const [zoom, setZoom] = useState<Photo | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const zoomRef = useRef<HTMLDialogElement>(null)
  const orderRef = useRef<HTMLDialogElement>(null)

  useEffect(() => { localStorage.setItem(storageKey, JSON.stringify([...selected])) }, [selected])

  function toggle(id: string) {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    setSelected(next)
  }

  if (receipt) {
    return (
      <main className="envelope">
        <div>
          <h1>Order tersimpan</h1>
          <p>Kirim nota ini ke WhatsApp kami untuk mengatur pembayaran.</p>
          <pre className="nota">{receipt.nota.replaceAll('*', '')}</pre>
          <a className="button" href={receipt.waUrl} target="_blank" rel="noreferrer">Kirim nota lewat WhatsApp</a>
          <button className="quiet" onClick={() => setReceipt(null)}>Pilih foto lain</button>
        </div>
      </main>
    )
  }

  return (
    <>
      <header className="top">
        <div>
          <h1>{event.name}</h1>
          <p>{event.photos.length ? 'Ketuk foto untuk memilih.' : 'Foto belum tersedia. Buka lagi halaman ini nanti.'}</p>
        </div>
        <button className="quiet" onClick={onLogout}>Ganti event</button>
      </header>

      {/* shortcut: grid memakai file preview 200 KB langsung, buat thumbnail kecil kalau event ribuan foto terasa berat di HP */}
      <ul className="sheet">
        {event.photos.map((p) => (
          <li key={p.id}>
            <label className="frame">
              <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
              <img src={src(p)} alt={`Foto ${p.file}`} loading="lazy" />
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path pathLength="1" d="M58 7C28 3 6 22 6 50s20 45 46 43 43-20 42-46S72 8 38 11" />
              </svg>
            </label>
            <div className="caption">
              <span title={p.file}>{p.file}</span>
              <button className="quiet" aria-label={`Perbesar ${p.file}`}
                onClick={() => { setZoom(p); zoomRef.current?.showModal() }}>Perbesar</button>
            </div>
          </li>
        ))}
      </ul>

      {selected.size > 0 && (
        <div className="orderbar">
          <strong aria-live="polite">{selected.size} foto dipilih</strong>
          <button onClick={() => orderRef.current?.showModal()}>Pesan foto</button>
        </div>
      )}

      <dialog ref={zoomRef} className="zoom" aria-label={zoom?.file} onClose={() => setZoom(null)}>
        {zoom && (
          <>
            <img src={src(zoom)} alt={`Foto ${zoom.file}`} />
            <div>
              <button onClick={() => toggle(zoom.id)}>{selected.has(zoom.id) ? 'Batal pilih' : 'Pilih foto'}</button>
              <button className="quiet" onClick={() => zoomRef.current?.close()}>Tutup</button>
            </div>
          </>
        )}
      </dialog>

      <dialog ref={orderRef} aria-labelledby="order-title">
        <OrderForm photoIds={[...selected]} onCancel={() => orderRef.current?.close()}
          onDone={(r) => { orderRef.current?.close(); setSelected(new Set()); setReceipt(r) }} />
      </dialog>
    </>
  )
}

function OrderForm({ photoIds, onCancel, onDone }: { photoIds: string[]; onCancel: () => void; onDone: (r: Receipt) => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = Object.fromEntries(new FormData(e.currentTarget))
    setBusy(true)
    try {
      onDone(await post('/api/orders', { ...form, photoIds }))
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <h2 id="order-title">Pesan {photoIds.length} foto</h2>
      <label>Nama<input name="name" required maxLength={100} autoComplete="name" /></label>
      <label>Nomor WhatsApp<input name="phone" type="tel" required placeholder="081234567890" autoComplete="tel" /></label>
      <label>Catatan, boleh kosong<textarea name="note" maxLength={500} rows={3} placeholder="Misalnya ukuran cetak" /></label>
      <p className="error" role="alert">{error}</p>
      <button disabled={busy}>{busy ? 'Menyimpan…' : 'Pesan foto'}</button>
      <button type="button" className="quiet" onClick={onCancel}>Kembali</button>
    </form>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
