# Order foto online

Aplikasi untuk studio foto: foto event disimpan di komputer studio, versi kecil ber-watermark
dikirim ke VPS, lalu customer memilih dan memesan foto dari HP.

1. Admin membuat event di dashboard. Sistem membuat kode 4 digit dan folder di `photo/`.
2. Admin menyalin foto ke folder itu. Foto baru dikompres dan dikirim ke VPS.
3. Customer membuka halaman live, memasukkan kode, memilih foto, lalu memesan.
4. Customer mengirim nota ke WhatsApp admin. Order juga muncul di dashboard.
5. Pembayaran diatur manual lewat WhatsApp.

| | Komputer studio (lokal) | VPS (live) |
| --- | --- | --- |
| Perintah | `bun run local` | `bun run live` |
| Alamat | http://localhost:4000 | port 3000, di belakang HTTPS |
| Foto | File asli di `photo/` | Preview ber-watermark di `data/preview/` |
| Database | `data/local.db` | `data/live.db` |

Dibuat dengan Bun, Hono, SQLite, React, dan sharp.

## Pengaturan `.env`

Salin `.env.example` jadi `.env` di kedua komputer. File `.env` tidak ikut ke Git.

| Nama | Dipakai di | Isi |
| --- | --- | --- |
| `SYNC_TOKEN` | keduanya | Token rahasia, minimal 32 karakter, harus sama persis. Buat dengan `openssl rand -hex 32` |
| `LIVE_URL` | lokal | Alamat live, wajib `https://` (kecuali `http://localhost`) |
| `WATERMARK_TEXT` | lokal | Teks watermark. Kalau diganti, semua foto diproses dan dikirim ulang |
| `PHOTO_DIR` | lokal | Folder foto asli, bawaannya `./photo` |
| `WA_NUMBER` | live | Nomor WhatsApp admin penerima nota, format `628...` |
| `DOMAIN` | live (Docker) | Domain halaman customer, tanpa `https://` |
| `PORT` | opsional | Mengganti port bawaan (lokal 4000, live 3000) |
| `DATA_DIR` | opsional | Mengganti folder database dan preview, bawaannya `./data` |

Kalau `SYNC_TOKEN` di VPS diganti, sinkron berhenti sampai token di studio disamakan, dan customer
harus memasukkan kode lagi.

## Menjalankan di komputer studio

Butuh [Bun](https://bun.sh).

    bun install
    cp .env.example .env    # lalu isi
    bun run local

Untuk mencoba tanpa VPS, isi `LIVE_URL=http://localhost:3000` dan `WA_NUMBER`, lalu jalankan
`bun run live` di terminal kedua.

Dashboard tidak memakai login, jadi hanya bisa dibuka dari komputer itu sendiri.

## Cara kerja sinkron

Sinkron memakai HTTPS biasa ke API aplikasi ini di VPS, tanpa S3, FTP, atau rsync. Koneksi selalu
dimulai dari studio, jadi komputer studio tidak perlu IP publik atau port terbuka. Setiap kiriman
membawa `SYNC_TOKEN`.

Selama `bun run local` aktif, langkah ini diulang dengan jeda 10 detik:

1. Ambil order baru dari live dan simpan ke `data/local.db`.
2. Periksa setiap folder event. Folder yang tidak berubah dilewati.
3. Minta daftar foto dan versinya dari live. Versi dibuat dari ukuran file, waktu diubah, dan teks watermark.
4. Hapus foto di live yang sudah tidak ada di folder.
5. Kompres foto yang baru atau berubah, beri watermark, lalu kirim satu per satu.

Yang perlu diketahui:

- **Ukuran preview:** sisi pendek 720 piksel, target maksimal 200 KB. File asli tidak pernah diubah atau dikirim.
- **Format:** JPG, PNG, WebP, dan TIFF. RAW, HEIC, dan subfolder dilewati.
- **Menghapus foto dari folder juga menghapusnya dari live.** Kalau folder kosong sama sekali, foto di live dibiarkan.
- **Internet putus:** sinkron dilanjutkan otomatis tanpa mengirim ulang foto yang sudah sampai.
- **Komputer studio mati:** customer tetap bisa memilih dan memesan. Order masuk ke dashboard saat `bun run local` jalan lagi.

## Memasang di VPS dengan Docker (disarankan)

`docker-compose.yml` menjalankan live dan Caddy, yang mengurus HTTPS otomatis. Hanya untuk VPS:
komputer studio tetap memakai `bun run local`.

Sebelum mulai: arahkan domain ke IP VPS, buka port 80 dan 443, dan pastikan belum dipakai program
lain. Belum punya domain? Pakai `IP-DENGAN-STRIP.sslip.io`, contoh `203-0-113-5.sslip.io`.

1. Pasang [Docker](https://docs.docker.com/engine/install/), lalu ambil project ini:

       git clone git@github.com:setopratama/photo.git
       cd photo

2. Buat `.env`, lalu isi `DOMAIN`, `SYNC_TOKEN` (sama dengan di studio), dan `WA_NUMBER`:

       cp .env.example .env
       chmod 600 .env
       nano .env

3. Jalankan dan periksa:

       docker compose up -d --build
       docker compose logs -f

4. Di komputer studio, isi `LIVE_URL=https://DOMAIN-ANDA` dan jalankan ulang `bun run local`.

   Pernah mencoba order di `localhost`? Hentikan `bun run local`, lalu hapus order percobaan dari
   dashboard. Tanpa ini, order pertama dari VPS terlewat karena nomornya sama. Event dan foto tetap ada:

       bun -e "new (require('bun:sqlite').Database)('data/local.db').run('DELETE FROM orders')"

| Keperluan | Perintah |
| --- | --- |
| Memperbarui | `git pull && docker compose up -d --build` |
| Setelah mengubah `.env` | `docker compose up -d` |
| Menghentikan, data tetap ada | `docker compose down` |
| Melihat log | `docker compose logs live` |

**Jangan jalankan `docker compose down -v`.** Opsi `-v` menghapus semua order dan preview.

Kalau VPS sudah punya nginx atau Caddy sendiri di port 80 dan 443, hapus layanan `caddy`, tambahkan
`ports: ["127.0.0.1:3000:3000"]` ke layanan `live`, lalu arahkan proxy itu ke `127.0.0.1:3000`. Untuk
nginx, lihat catatan `X-Forwarded-For` di bawah.

## Memasang di VPS tanpa Docker

Contoh untuk Ubuntu atau Debian. Arahkan domain ke IP VPS dan buka port 80 dan 443. Belum punya
domain? Pakai `IP-DENGAN-STRIP.sslip.io`, contoh `203-0-113-5.sslip.io`.

1. Pasang Bun ke `/usr/local/bin`, lalu pasang [Caddy](https://caddyserver.com/docs/install):

       curl -fsSL https://bun.sh/install | sudo BUN_INSTALL=/usr/local bash

2. Salin project ini ke `/opt/photo`, tanpa `node_modules`, `data`, `photo`, dan `.env`. Lalu:

       cd /opt/photo
       sudo bun install --production
       sudo cp .env.example .env
       sudo nano .env          # isi SYNC_TOKEN yang sama dan WA_NUMBER
       sudo useradd --system --home /opt/photo photo
       sudo chown -R photo: /opt/photo
       sudo chmod 600 .env

3. Isi `/etc/caddy/Caddyfile`, lalu `sudo systemctl reload caddy`. HTTPS diurus Caddy:

       foto.domainanda.com {
           reverse_proxy 127.0.0.1:3000
       }

4. Isi `/etc/systemd/system/photo.service`:

       [Unit]
       After=network.target

       [Service]
       WorkingDirectory=/opt/photo
       Environment=NODE_ENV=production
       ExecStart=/usr/local/bin/bun src/live.ts
       Restart=always
       User=photo

       [Install]
       WantedBy=multi-user.target

5. Jalankan dan periksa:

       sudo systemctl daemon-reload
       sudo systemctl enable --now photo
       sudo journalctl -u photo -n 20

6. Di komputer studio, ganti `LIVE_URL` ke alamat `https://` tadi dan jalankan ulang `bun run local`.

Kalau memakai nginx, tambahkan `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`.
Tanpa itu, batas salah kode berlaku untuk semua customer sekaligus.

Untuk memperbarui: salin versi baru, jalankan `bun install` lagi, lalu `sudo systemctl restart photo`.

## Keamanan kode event

Kode 4 digit hanya punya 10.000 kemungkinan. Satu alamat IP dibatasi 10 kali salah per jam, tetapi
orang yang gigih tetap bisa menemukan event lain. Jangan pakai untuk foto yang sensitif.

## Backup

- **Studio:** folder `photo/` (satu-satunya tempat foto asli) dan `data/local.db`.
- **VPS:** `data/live.db`. Preview tidak perlu di-backup karena bisa dikirim ulang dengan menjalankan ulang `bun run local`.

Selama server jalan, data terbaru bisa masih ada di file `-wal`. Jangan hanya menyalin file `.db`, pakai:

    bun run backup          # di VPS, hasilnya data/live-backup.db

Dengan Docker:

    docker compose exec live bun run backup
    docker compose cp live:/app/data/live-backup.db .

Kalau `live.db` hilang, pulihkan dari backup. Database kosong memulai nomor order dari 1 lagi,
sehingga order baru tidak terambil ke dashboard.

## Kalau ada masalah

| Pesan | Yang perlu dilakukan |
| --- | --- |
| `... belum diisi di .env` | Buat `.env` dari `.env.example`, lalu isi nama yang disebut |
| `WA_NUMBER harus format 62...` | Ganti nomor contoh dengan nomor asli, tanpa `+` atau `0` di depan |
| `Live menjawab 401` | Samakan `SYNC_TOKEN` di kedua `.env`, lalu jalankan ulang keduanya |
| `Tidak bisa terhubung ke live` | Periksa internet, `LIVE_URL`, dan `sudo systemctl status photo` di VPS |
| `Tidak bisa dibaca: ...` | File rusak atau belum selesai disalin. Salin ulang file itu |
| `Folder kosong. ... foto di live dibiarkan` | Kembalikan foto ke folder, atau abaikan kalau foto asli memang sudah diarsipkan |

## Pengembangan

    bun test             # alur lengkap: event, sinkron, order
    bun run typecheck

| File | Isi |
| --- | --- |
| `src/local.ts` | Dashboard API dan sinkron |
| `src/live.ts` | API customer dan penerima sinkron |
| `src/compress.ts` | Kompres, watermark, dan thumbnail |
| `web/local.tsx`, `web/live.tsx` | Tampilan dashboard dan customer |
