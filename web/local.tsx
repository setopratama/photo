import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { nota, waLink } from '../src/nota'
import type { State, Status } from '../src/local'

function App() {
  const [state, setState] = useState<State>()
  const [offline, setOffline] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    try {
      setState(await (await fetch('/api/state')).json())
      setOffline(false)
    } catch {
      setOffline(true)
    }
  }
  useEffect(() => {
    load()
    const timer = setInterval(load, 3000)
    return () => clearInterval(timer)
  }, [])

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    try {
      const res = await fetch('/api/events', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form))),
      })
      setError(res.ok ? '' : ((await res.json()).error ?? 'Event gagal dibuat.'))
      if (res.ok) form.reset()
    } catch {
      setError('Server lokal tidak menjawab. Jalankan lagi dengan: bun run local')
    }
    load()
  }

  const problem = offline ? 'Server lokal tidak menjawab. Jalankan lagi dengan: bun run local' : state?.error
  return (
    <div className="desk">
      {problem && <p className="banner" role="alert">{problem}</p>}

      <form className="create" onSubmit={create}>
        <label htmlFor="name">Nama event</label>
        <div><input id="name" name="name" required maxLength={100} placeholder="Wisuda 2026" /><button>Buat event</button></div>
        <p className="error" role="alert">{error}</p>
      </form>

      <h1>Event</h1>
      {state && !state.events.length && <p>Belum ada event. Buat satu di atas, lalu salin foto ke foldernya.</p>}
      {state?.events.map((ev) => (
        <article className="event" key={ev.code}>
          <strong className="ticket" aria-label={`Kode ${ev.code}`}>{ev.code}</strong>
          <div>
            <h2>{ev.name}</h2>
            <p><code>{ev.folder}</code> <Copy text={ev.folder} label="Salin folder" /></p>
            <Progress status={ev.status} />
          </div>
          <Copy text={`Foto ${ev.name} bisa dipilih di ${state.liveUrl}\nKode: ${ev.code}`} label="Salin undangan" />
        </article>
      ))}
      <p className="hint">Foto yang dihapus dari folder juga hilang dari live. Subfolder tidak ikut di-upload.</p>

      <h1>Order</h1>
      {state && !state.orders.length && <p>Belum ada order.</p>}
      {state?.orders.map((o) => (
        <details className="order" key={o.id}>
          <summary>#{o.id} {o.name}, {o.files.length} foto, {o.event} <time>{new Date(o.created_at).toLocaleString('id-ID')}</time></summary>
          {o.note && <p>Catatan: {o.note}</p>}
          <p><a href={waLink(o.phone, nota(o))} target="_blank" rel="noreferrer">Kirim nota ke {o.phone}</a> <Copy text={o.files.join('\n')} label="Salin nama file" /></p>
          <ul>{o.files.map((f) => <li key={f}>{f}</li>)}</ul>
        </details>
      ))}
    </div>
  )
}

function Progress({ status: s }: { status?: Status }) {
  if (!s) return <p>Menunggu sync…</p>
  return (
    <>
      <p>{s.total ? `${s.synced} dari ${s.total} foto sudah di live` : 'Folder masih kosong'}{s.skipped > 0 && `, ${s.skipped} item dilewati (bukan foto atau subfolder)`}</p>
      {s.error && <p className="error" role="alert">{s.error}</p>}
      {s.failed.length > 0 && <p className="error" role="alert">Tidak bisa dibaca: {s.failed.join(', ')}</p>}
    </>
  )
}

function Copy({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button className="quiet" onClick={async () => {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }}>{copied ? 'Tersalin' : label}</button>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
