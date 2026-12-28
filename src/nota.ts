export type Order = {
  id: number
  code: string
  event: string
  name: string
  phone: string
  note: string
  files: string[]
  created_at: string
}

export const nota = (o: Order) =>
  [
    `*Nota Order #${o.id}*`,
    `Event: ${o.event} (${o.code})`,
    `Nama: ${o.name}`,
    `WA: ${o.phone}`,
    `Jumlah foto: ${o.files.length}`,
    ...(o.note ? [`Catatan: ${o.note}`] : []),
  ].join('\n')

export const waLink = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
