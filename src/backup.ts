import { Database } from 'bun:sqlite'
import { rmSync } from 'node:fs'

// Salinan utuh live.db, aman dijalankan selagi server hidup.
const dir = process.env.DATA_DIR || './data'
const db = new Database(`${dir}/live.db`, { readwrite: true, create: false })
rmSync(`${dir}/live-backup.db`, { force: true })
db.run(`VACUUM INTO '${`${dir}/live-backup.db`.replaceAll("'", "''")}'`)
console.log(`Backup tersimpan di ${dir}/live-backup.db`)
