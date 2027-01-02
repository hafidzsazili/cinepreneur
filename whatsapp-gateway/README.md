# Self-Hosted Open-Source WhatsApp Gateway (WAHA)

Panduan singkat menjalankan gateway WhatsApp **100% gratis tanpa batas waktu & tanpa watermark** di PC/VPS/Raspberry Pi milik sendiri agar website **Cinepreneur 2026** otomatis mengirim:
1. **WA 1:** Invoice **PDF** resmi (`Invoice_Cinepreneur2026_<ORDER_ID>.pdf`)
2. **WA 2:** Gambar **QR Code E-Pass PNG** (`EPass_Cinepreneur2026_<TICKET_CODE>.png`)

> **Catatan keamanan:** Gunakan **nomor WhatsApp khusus panitia** (bukan nomor pribadi utama) dan pastikan `WAHA_API_KEY` panjang & acak.

---

## 1. Jalankan WAHA dengan Docker (di PC / VPS yang aktif 24 jam)

Buat file `.env` di dalam folder ini:

```env
WAHA_API_KEY=ganti_dengan_kunci_acak_panjang
WAHA_DASHBOARD_PASSWORD=ganti_dengan_password_dashboard
```

Lalu jalankan:

```bash
docker compose up -d
```

## 2. Scan QR WhatsApp (1x saja)

1. Buka `http://localhost:3001/dashboard` di browser Anda (login pakai `admin` & `WAHA_DASHBOARD_PASSWORD`).
2. Buat/jalankan session bernama **`default`**.
3. Scan QR Code yang muncul dengan aplikasi WhatsApp khusus panitia (*Perangkat Tertaut → Tautkan Perangkat*).

## 3. Publikasikan URL HTTPS ke Internet (Gratis)

Agar server **Cinepreneur 2026** (`https://cinepreneur.ai.studio`) bisa menghubungi PC/VPS Anda secara aman lewat HTTPS, gunakan **Cloudflare Tunnel** (gratis selamanya):

```bash
cloudflared tunnel --url http://localhost:3001
```

Salin URL `https://....trycloudflare.com` yang muncul (atau gunakan named tunnel ke domain Anda sendiri agar URL-nya permanen).

## 4. Hubungkan ke AI Studio

Buka **Settings → Secrets** di AI Studio, tambahkan:

- **`WHATSAPP_API_URL`**: URL HTTPS tunnel WAHA Anda (contoh: `https://wa.domainanda.com`)
- **`WHATSAPP_API_KEY`**: sama persis dengan `WAHA_API_KEY` di langkah 1
- **`WHATSAPP_SESSION`**: `default` (opsional)

Lalu klik **Publish / Update**. Buka halaman **Admin (`#admin`)** → pastikan badge berubah menjadi **`WA Self-Host: Terpasang`** → coba tekan **Tes Kirim 2 WA**!
