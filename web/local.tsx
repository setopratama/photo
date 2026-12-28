import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { nota, waLink, type Order } from '../src/nota'
import type { State, Status } from '../src/local'

type Event = State['events'][number]

const DOWN = 'Server lokal tidak menjawab. Jalankan lagi dengan: bun run local'
const time = (iso: string) => new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const date = (iso: string) => new Date(iso).toLocaleDateString('id-ID', { dateStyle: 'medium' })
const number = (n: number) => n.toLocaleString('id-ID')
const needsWork = ({ status: s }: Event) => !s || !s.total || s.synced < s.total || !!s.error

const ICONS = {
  home: 'M2.5 9 10 3l7.5 6v8h-5v-5h-5v5h-5z',
  order: 'M4 2.5h12v15l-3-2-3 2-3-2-3 2zM7 7h6M7 10.5h6',
  event: 'M2.5 5h5l2 2h8v9.5h-15z',
}

function App() {
  const [state, setState] = useState<State>()
  const [offline, setOffline] = useState(false)
  const [hash, setHash] = useState(location.hash)
  const [orderId, setOrderId] = useState<number | null>(null)
  const createRef = useRef<HTMLDialogElement>(null)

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
    const onHash = () => { setHash(location.hash); scrollTo(0, 0) }
    addEventListener('hashchange', onHash)
    return () => { clearInterval(timer); removeEventListener('hashchange', onHash) }
  }, [])

  const problem = offline ? DOWN : state?.error
  const [, page = '', code] = hash.split('/')
  const openCreate = () => createRef.current?.showModal()
  const openOrder = state?.orders.find((o) => o.id === orderId)

  const nav = (target: string, icon: keyof typeof ICONS, label: string, count?: number) => (
    <a href={`#/${target}`} aria-current={page === target ? 'page' : undefined}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d={ICONS[icon]} /></svg>
      {label}
      {!!count && <span>{number(count)}</span>}
    </a>
  )

  function content(state: State) {
    const event = state.events.find((ev) => ev.code === code)
    if (page === 'event' && event) return <EventDetail event={event} state={state} onOpen={setOrderId} />
    if (page === 'event') return <Events state={state} onCreate={openCreate} />
    if (page === 'order') return <Orders state={state} onOpen={setOrderId} />
    return <Summary state={state} onOpen={setOrderId} onCreate={openCreate} />
  }

  return (
    <div className="app">
      <aside className="side">
        <p className="brand">Order foto</p>
        <button onClick={openCreate}>Buat event</button>
        <nav aria-label="Menu utama">
          {nav('', 'home', 'Ringkasan')}
          {nav('order', 'order', 'Order', state?.orders.length)}
          {nav('event', 'event', 'Event', state?.events.length)}
        </nav>
        {state && (
          <div className="side-foot">
            <p className={problem ? 'status bad' : 'status'}>{problem ? 'Tidak terhubung ke live' : 'Terhubung ke live'}</p>
            <a href={state.liveUrl} target="_blank" rel="noreferrer">Buka halaman customer</a>
          </div>
        )}
      </aside>

      <main className="work">
        {problem && <p className="banner" role="alert">{problem}</p>}
        {state && content(state)}
      </main>

      <dialog ref={createRef} className="create" aria-labelledby="create-title">
        <CreateForm onClose={() => createRef.current?.close()} onCreated={async (code) => {
          await load()
          createRef.current?.close()
          location.hash = `#/event/${code}`
        }} />
      </dialog>
      {openOrder && <OrderDrawer key={openOrder.id} order={openOrder} onClose={() => setOrderId(null)} />}
    </div>
  )
}

function CreateForm({ onClose, onCreated }: { onClose: () => void; onCreated: (code: string) => Promise<void> }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    setBusy(true)
    try {
      const res = await fetch('/api/events', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form))),
      })
      const data = await res.json().catch(() => ({}))
      setError(res.ok ? '' : (data.error ?? 'Event gagal dibuat. Lihat pesan di terminal server lokal.'))
      if (res.ok) {
        form.reset()
        await onCreated(data.code)
      }
    } catch {
      setError(DOWN)
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <h2 id="create-title">Buat event</h2>
      <label>Nama event<input name="name" required maxLength={100} placeholder="Misalnya Wisuda 2026" /></label>
      <p className="hint">Kode 4 angka dan folder foto dibuat otomatis.</p>
      <p className="error" role="alert">{error}</p>
      <div className="actions">
        <button disabled={busy}>{busy ? 'Membuat…' : 'Buat event'}</button>
        <button type="button" className="quiet" onClick={onClose}>Batal</button>
      </div>
    </form>
  )
}

// ---------- Halaman ----------

function Summary({ state, onOpen, onCreate }: { state: State; onOpen: (id: number) => void; onCreate: () => void }) {
  const { orders, events } = state
  const today = new Date().toDateString()
  const attention = events.filter(needsWork)
  const figures: [string, number][] = [
    ['Order hari ini', orders.filter((o) => new Date(o.created_at).toDateString() === today).length],
    ['Semua order', orders.length],
    ['Foto dipesan', orders.reduce((sum, o) => sum + o.files.length, 0)],
    ['Foto di live', events.reduce((sum, ev) => sum + (ev.status?.synced ?? 0), 0)],
  ]
  return (
    <>
      <Head title="Ringkasan" />
      <dl className="figures">{figures.map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{number(n)}</dd></div>)}</dl>

      {attention.length > 0 && (
        <section>
          <h2>Perlu dicek</h2>
          <EventTable events={attention} orders={orders} />
        </section>
      )}
      <section>
        <div className="section-head">
          <h2>Order terbaru</h2>
          {orders.length > 5 && <a href="#/order">Lihat semua order</a>}
        </div>
        {orders.length ? <OrderTable orders={orders.slice(0, 5)} onOpen={onOpen} showEvent />
          : events.length ? <p>Belum ada order. Kirim undangan dari halaman event, lalu order customer muncul di sini.</p>
          : <><p>Mulai dengan membuat event. Setelah itu salin foto ke folder yang dibuatkan.</p><button onClick={onCreate}>Buat event</button></>}
      </section>
    </>
  )
}

function Orders({ state, onOpen }: { state: State; onOpen: (id: number) => void }) {
  const [query, setQuery] = useState('')
  const [code, setCode] = useState('')
  const q = query.trim().toLowerCase()
  const digits = q.replace(/\D/g, '').replace(/^0/, '')
  const orders = state.orders.filter((o) =>
    (!code || o.code === code) &&
    (!q || o.name.toLowerCase().includes(q) || `#${o.id}` === q || String(o.id) === q || (digits.length > 3 && o.phone.includes(digits))))
  return (
    <>
      <Head title="Order" />
      {state.orders.length === 0 ? <p>Belum ada order. Kirim undangan dari halaman event, lalu order customer muncul di sini.</p> : (
        <>
          <div className="tools">
            <input type="search" aria-label="Cari order" placeholder="Cari nama, nomor WA, atau nota" value={query} onChange={(e) => setQuery(e.target.value)} />
            <select aria-label="Saring menurut event" value={code} onChange={(e) => setCode(e.target.value)}>
              <option value="">Semua event</option>
              {state.events.map((ev) => <option key={ev.code} value={ev.code}>{ev.name} ({ev.code})</option>)}
            </select>
          </div>
          {orders.length ? <OrderTable orders={orders} onOpen={onOpen} showEvent /> : <p>Tidak ada order yang cocok. Ubah kata pencarian atau pilih event lain.</p>}
        </>
      )}
    </>
  )
}

function Events({ state, onCreate }: { state: State; onCreate: () => void }) {
  return (
    <>
      <Head title="Event" />
      {state.events.length ? <EventTable events={state.events} orders={state.orders} />
        : <><p>Belum ada event. Buat satu, lalu salin foto ke folder yang dibuatkan.</p><button onClick={onCreate}>Buat event</button></>}
    </>
  )
}

function EventDetail({ event: ev, state, onOpen }: { event: Event; state: State; onOpen: (id: number) => void }) {
  const orders = state.orders.filter((o) => o.code === ev.code)
  const latest = ev.status?.latest ?? []
  return (
    <>
      <a className="back" href="#/event">Semua event</a>
      <Head title={ev.name}><Copy primary text={`Foto ${ev.name} bisa dipilih di ${state.liveUrl}\nKode: ${ev.code}`} label="Salin undangan customer" /></Head>
      <dl className="facts">
        <div><dt>Kode customer</dt><dd><Ticket code={ev.code} /></dd></div>
        <div><dt>Foto</dt><dd><SyncStatus status={ev.status} /></dd></div>
        <div><dt>Folder</dt><dd>{ev.folder} <Copy text={ev.folder} label="Salin lokasi" /></dd></div>
        <div><dt>Dibuat</dt><dd>{date(ev.created_at)}</dd></div>
      </dl>
      <section>
        <h2>Foto{ev.status && ev.status.total > latest.length ? `, ${latest.length} terakhir dari ${number(ev.status.total)}` : ''}</h2>
        {latest.length ? <Prints code={ev.code} files={latest} /> : <p>Folder masih kosong. Salin foto ke folder di atas, lalu foto dikirim otomatis.</p>}
        <p className="hint">Foto yang dihapus dari folder juga hilang dari live. Subfolder tidak ikut dikirim.</p>
      </section>
      <section>
        <h2>Order</h2>
        {orders.length ? <OrderTable orders={orders} onOpen={onOpen} /> : <p>Belum ada order untuk event ini. Kirim undangannya ke customer.</p>}
      </section>
    </>
  )
}

// ---------- Bagian ----------

const Head = ({ title, children }: { title: string; children?: ReactNode }) => <header className="head"><h1>{title}</h1>{children}</header>
const Ticket = ({ code }: { code: string }) => <strong className="ticket">{code}</strong>

function OrderTable({ orders, onOpen, showEvent }: { orders: Order[]; onOpen: (id: number) => void; showEvent?: boolean }) {
  return (
    <table>
      <thead><tr><th className="wide">Nota</th><th>Customer</th>{showEvent && <th className="wide">Event</th>}<th>Foto</th><th>Waktu</th></tr></thead>
      <tbody>
        {orders.map((o) => (
          <tr key={o.id}>
            <td className="wide num">#{o.id}</td>
            <td><button className="row" onClick={() => onOpen(o.id)}>{o.name}</button></td>
            {showEvent && <td className="wide">{o.event}</td>}
            <td className="num">{number(o.files.length)}</td>
            <td className="num">{time(o.created_at)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function EventTable({ events, orders }: { events: Event[]; orders: Order[] }) {
  return (
    <table>
      <thead><tr><th>Kode</th><th>Event</th><th>Foto</th><th className="wide">Order</th><th className="wide">Dibuat</th></tr></thead>
      <tbody>
        {events.map((ev) => (
          <tr key={ev.code}>
            <td><Ticket code={ev.code} /></td>
            <td><a className="row" href={`#/event/${ev.code}`}>{ev.name}</a></td>
            <td><SyncStatus status={ev.status} /></td>
            <td className="wide num">{number(orders.filter((o) => o.code === ev.code).length)}</td>
            <td className="wide num">{date(ev.created_at)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function SyncStatus({ status: s }: { status?: Status }) {
  if (!s) return <>Menunggu giliran dikirim…</>
  return (
    <>
      {!s.total ? 'Folder masih kosong' : s.synced === s.total ? `${number(s.total)} di live` : `${number(s.synced)} dari ${number(s.total)} di live`}
      {s.synced < s.total && <progress max={s.total} value={s.synced} aria-label="Foto terkirim ke live" />}
      {s.skipped > 0 && <span className="hint">{s.skipped} item dilewati karena bukan foto</span>}
      {s.error && <span className="error" role="alert">{s.error}</span>}
      {s.failed.length > 0 && <span className="error" role="alert">Tidak bisa dibaca: {s.failed.join(', ')}</span>}
    </>
  )
}

function OrderDrawer({ order: o, onClose }: { order: Order; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className="drawer" aria-labelledby="order-title" onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close() }}>
      <div className="drawer-body">
        <header className="head"><h2 id="order-title">{o.name}</h2><button className="quiet" onClick={() => ref.current?.close()}>Tutup</button></header>
        <dl className="facts">
          <div><dt>Nota</dt><dd>#{o.id}</dd></div>
          <div><dt>Event</dt><dd><a href={`#/event/${o.code}`} onClick={() => ref.current?.close()}>{o.event}</a></dd></div>
          <div><dt>WhatsApp</dt><dd>{o.phone}</dd></div>
          <div><dt>Waktu</dt><dd>{time(o.created_at)}</dd></div>
          {o.note && <div><dt>Catatan</dt><dd className="note">{o.note}</dd></div>}
        </dl>
        <div className="actions">
          <a className="button" href={waLink(o.phone, nota(o))} target="_blank" rel="noreferrer">Kirim nota lewat WhatsApp</a>
          <Copy text={o.files.join('\n')} label="Salin nama file" />
        </div>
        <h3>{number(o.files.length)} foto dipesan</h3>
        <Prints code={o.code} files={o.files} />
      </div>
    </dialog>
  )
}

const Prints = ({ code, files }: { code: string; files: string[] }) => (
  <ul className="prints">{files.map((f) => <li key={f}><Thumb code={code} file={f} /><span title={f}>{f}</span></li>)}</ul>
)

function Thumb({ code, file }: { code: string; file: string }) {
  const [missing, setMissing] = useState(false)
  if (missing) return <div className="missing">Foto tidak bisa dibuka</div>
  return <img src={`/api/thumb/${code}/${encodeURIComponent(file)}`} alt="" loading="lazy" onError={() => setMissing(true)} />
}

function Copy({ text, label, primary }: { text: string; label: string; primary?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <button className={primary ? '' : 'quiet'} onClick={async () => {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }}>{copied ? 'Tersalin' : label}</button>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
