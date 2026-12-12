# Panduan Instalasi & Pengoperasian Open Attendance

Dokumen ini menjelaskan kesiapan Backend, prasyarat sistem, cara menjalankan proyek dari GitHub hanya dengan **1 perintah**, serta cara memasang **PWA khusus Karyawan / User** lengkap dengan **shortcut Scan QR Absensi**.

---

## 1. Status Backend (BE) & Arsitektur

Seluruh logika Backend (BE) **sudah terimplementasi penuh** di dalam folder `apps/api/src/` dan dijalankan otomatis oleh `server.ts`:

- **Database & Migrasi Otomatis**: Mendukung **SQLite** (langsung jalan tanpa instalasi server database tambahan) maupun **PostgreSQL** (`DB_CLIENT=postgres`). Saat server menyala, skema & data demo awal dimigrasi otomatis (`001_initial_schema`, `002_user_portal_and_requests`, `003_rfid_qr_messages_device_lock`).
- **Autentikasi & Penguncian Perangkat**:
  - Login Admin (`scrypt` + JWT Bearer di memori).
  - Login Portal User menggunakan **ID Anggota + PIN 4 digit** maupun **Username + Password**, dilengkapi penguncian perangkat dua arah (`bound_device_id`) dan sesi persisten aman via cookie `HttpOnly` agar karyawan tidak perlu login ulang saat membuka PWA atau shortcut kamera.
- **Metode Absensi Anti-Titip Absen**:
  - **Tap Kartu RFID** (`POST /api/v1/kiosk/rfid`) dengan pengiriman otomatis saat tap, fallback PIN setelah gagal > 3x, dan pelaporan kartu bermasalah (`POST /api/v1/kiosk/rfid-report`).
  - **QR Code Dinamis 60 Detik** (`GET /api/v1/kiosk/qr-token` & `POST /api/v1/user/qr-attend`) bertanda tangan HMAC yang hanya valid 60 detik dan harus dipindai dari akun karyawan yang login pada perangkat terdaftar.
  - **PIN 4 Digit Kiosk** (`POST /api/v1/kiosk/attend`).
- **Pengajuan, Pesan Admin, Notifikasi, & Ekspor**: Pengajuan izin/koreksi, persetujuan & edit status Admin, pesan langsung Admin ke Notifikasi User, serta ekspor laporan CSV/XLSX.

---

## 2. Persiapan Sebelum Menjalankan

1. **Node.js versi 20 atau lebih baru** (disarankan Node.js 20 LTS / 22 LTS).
2. **Git** dan **npm** (bawaan Node.js).
3. *(Opsional untuk testing Kamera QR & PWA di HP)*:
   - Kamera browser (`getUserMedia`) dan instalasi PWA mewajibkan koneksi **HTTPS** (kecuali diakses lewat `http://localhost:3000` di komputer lokal).
   - Jika menguji dari HP di jaringan Wi-Fi lokal, gunakan HTTPS reverse proxy / tunnel (misalnya Cloudflare Tunnel / ngrok / Caddy HTTPS).

---

## 3. Menjalankan Proyek dari GitHub (1 Command)

Setelah melakukan `git clone` dan masuk ke folder proyek:

```bash
git clone <URL_REPOSITORY_GITHUB_ANDA>
cd <NAMA_FOLDER_PROYEK>
```

Jalankan cukup **1 perintah berikut** di terminal:

```bash
node scripts/start.mjs
```

> Jika dependensi `node_modules` sudah pernah diinstal sebelumnya, Anda juga bisa menjalankan `npm run boot`.

Perintah tersebut akan otomatis menjalankan rangkaian berikut:
1. Memastikan Node.js ≥ v20.
2. Membuat file `.env` otomatis dari `.env.example` (mode `SQLite` siap pakai, lengkap dengan `PIN_PEPPER` dan `JWT_SECRET` acak lokal agar sesi User PWA tetap tersimpan meski server direstart).
3. Menjalankan `npm install` otomatis jika `node_modules` belum ada.
4. Menjalankan server Full-Stack (`npm run dev`) di port **3000** hingga muncul tautan:
   - **Web Admin & Login Utama:** `http://localhost:3000/`
   - **Portal User & Install PWA:** `http://localhost:3000/portal`

*(Jika ingin memakai **PostgreSQL** untuk produksi, ubah `DB_CLIENT=postgres`, `DB_HOST`, `DB_NAME`, `DB_USER`, dan `DB_PASSWORD` di file `.env`, lalu jalankan `npm run build && npm run start`.)*

---

## 4. Cara Install & Pakai PWA Khusus Karyawan / User

Sistem sengaja membatasi manifest PWA pada scope **`/portal`** sehingga:
- **Admin** tetap membuka aplikasi lewat web browser biasa (`/`), tidak dijadikan aplikasi PWA.
- **Karyawan / User** memiliki aplikasi PWA terpisah pada alamat **`/portal`**.

### Langkah Instalasi PWA User
1. Buka alamat **`https://<domain-anda>/portal`** (atau `http://localhost:3000/portal` di lokal) menggunakan Chrome (Android/Desktop) atau Safari (iPhone).
2. Login **minimal satu kali** sebagai User (misal ID `EMP-001` & PIN `1111`, atau `user1` / `user1234`). Saat login pertama, perangkat otomatis terkunci ke akun tersebut dan sesi aman disimpan di cookie `HttpOnly`.
3. Tekan tombol **Install App** di pojok kanan atas Portal User (atau di Android Chrome pilih menu `⋮` → **Tambahkan ke layar utama / Install aplikasi**; di iOS Safari ketuk **Bagikan** → **Tambahkan ke Layar Utama**).

### Cara Pakai Shortcut Tahan Ikon ("Scan QR Absensi")
1. Setelah terpasang di layar utama HP (Android/Desktop Chrome), **tekan dan tahan ikon aplikasi "Absensi"**.
2. Pilih shortcut **Scan QR Absensi** (`/portal?action=scan`).
3. Aplikasi langsung masuk ke Portal User tanpa perlu login ulang dan **otomatis membuka kamera pemindai QR**.
4. Arahkan kamera ke **QR Code 60 detik** di layar Kiosk — QR akan otomatis terbaca dan absensi masuk/pulang langsung tercatat.

*(Catatan: Untuk keamanan, jika Anda menekan **Keluar (Logout)** secara manual atau **Admin me-reset kunci perangkat** pada tab Data Anggota, login ulang akan diminta pada pembukaan berikutnya.)*

---

## 5. Akun Demo & Reset Kunci Perangkat

- **Admin Awal:** Saat database masih kosong, halaman login `/` menampilkan form **Buat Admin Awal** (atau login dengan akun admin yang sudah dibuat).
- **Demo Karyawan / User (bawaan migrasi):**
  - ID `EMP-001` / PIN `1111` / RFID `RFID-001` / Akun `user1` & password `user1234`
  - ID `EMP-002` / PIN `2222` / RFID `RFID-002`
  - ID `EMP-003` / PIN `3333` / RFID `RFID-003`
- **Reset Kunci Perangkat:** Buka Panel Admin → **Data Anggota** → klik ikon **Edit** pada anggota → buka tab **Data Karyawan/Siswa/Mahasiswa** → klik **Reset Kunci Perangkat**.
- **Testing di Hari Sabtu/Minggu:** Buka Panel Admin → **Jadwal & SOP** → centang hari **Sabtu/Minggu** dan atur jam tutup, lalu klik **Simpan Jadwal & SOP**.
