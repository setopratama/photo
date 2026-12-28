export function need(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} belum diisi di .env`)
  return value
}

export function syncToken() {
  const token = need('SYNC_TOKEN')
  if (token.length < 32) throw new Error('SYNC_TOKEN minimal 32 karakter. Buat dengan: openssl rand -hex 32')
  return token
}
