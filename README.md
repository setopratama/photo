# Order foto online

- **Lokal (studio):** `bun run local`, dashboard di http://localhost:4000
- **Live (VPS):** `bun run live`, halaman customer di port 3000 di belakang HTTPS

Alurnya: buat event di dashboard, salin foto ke folder event di `photo/`, lalu setiap 10 detik
foto baru dikompres (720p, maksimal 200 KB, watermark) dan dikirim ke VPS. Customer masuk dengan
kode 4 digit, memilih foto, dan mengirim nota lewat WhatsApp. Order juga muncul di dashboard.

## Komputer studio

Butuh [Bun](https://bun.sh).

    bun install
    cp .env.example .env    # isi SYNC_TOKEN, LIVE_URL, WATERMARK_TEXT
    bun run local

## VPS

1. Pasang Bun dan [Caddy](https://caddyserver.com), salin project ini (tanpa `node_modules`, `data`, `photo`, `.env`) ke `/opt/photo`.
2. Jalankan `bun install`, lalu isi `.env` dengan `SYNC_TOKEN` yang sama dan `WA_NUMBER`.
3. `/etc/caddy/Caddyfile` (belum punya domain? pakai `IP-DENGAN-STRIP.sslip.io`, contoh `203-0-113-5.sslip.io`):

       foto.domainanda.com {
           reverse_proxy 127.0.0.1:3000
       }

4. `/etc/systemd/system/photo.service`, lalu `systemctl enable --now photo`:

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

   Sesuaikan path `bun` (`which bun`). User `photo` harus bisa menulis ke `/opt/photo/data`.

## Backup

- Studio: folder `photo/` (satu-satunya foto asli) dan `data/local.db`.
- VPS: `data/live.db`. Foto preview bisa dikirim ulang dengan menjalankan ulang server lokal.
