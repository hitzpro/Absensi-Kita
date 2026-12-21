# Open Attendance

Platform absensi modular full-stack (**PIN 4 Digit, Kartu RFID, & QR Dinamis 60 Detik**) dengan panel Admin terpusat, Kiosk absensi, serta **PWA khusus Karyawan / User** yang dilengkapi penguncian perangkat anti-titip absen dan shortcut kamera langsung.

---

## 1. Status Backend (BE) & Fitur Utama

Seluruh logika Backend (**BE**) dan Frontend sudah terimplementasi lengkap di repository ini (`server.ts` + `apps/api/src/`):

- **Database & Migrasi Otomatis:** Menggunakan **SQLite** siap pakai secara default (tanpa perlu install database server) atau **PostgreSQL** (`DB_CLIENT=postgres`). Migrasi tabel & data demo dijalankan otomatis saat server startup (`001_initial_schema`, `002_user_portal_and_requests`, `003_rfid_qr_messages_device_lock`).
- **3 Metode Absensi Kiosk & Anti-Titip Absen:**
  - **Tap Kartu RFID:** Input form otomatis fokus & langsung submit saat kartu ditap. Jika gagal > 3 kali, muncul opsi fallback absen **PIN 4 Digit** dan form **Laporkan Kartu Bermasalah** ke Admin.
  - **QR Code Dinamis (60 Detik):** Barcode/QR Kiosk otomatis berganti setiap 60 detik (bertanda tangan HMAC) dan **harus** dipindai melalui kamera di **Portal User** setelah login pada perangkat yang terdaftar.
  - **PIN 4 Digit:** Tersedia sebagai metode cepat dan cadangan ketika kartu RFID bermasalah.
- **Kunci Akun & Perangkat Dua Arah:** Saat User login pertama kali, sistem otomatis mengunci perangkat tersebut hanya untuk akun itu saja (orang lain tidak bisa login di HP tersebut, dan akun tersebut tidak bisa dibuka di perangkat lain kecuali kunci perangkat di-reset oleh Admin).
- **PWA Khusus User + Shortcut Tahan Ikon:**
  - Hanya halaman `/portal` yang bisa di-install sebagai **PWA** (Admin tetap menggunakan web `/`).
  - Setelah login minimal sekali, sesi persisten tersimpan aman di cookie `HttpOnly`. Menahan ikon aplikasi lalu memilih shortcut **Scan QR Absensi** akan langsung membuka kamera scanner dan auto-submit saat QR terbaca tanpa perlu login ulang.
- **Panel Admin Lengkap:** Manajemen anggota (modal 2 tab kontekstual), log & laporan CSV/XLSX, persetujuan/edit status pengajuan dengan indikator titik pengajuan masuk, pesan langsung Admin ke notifikasi User, pengumuman, Jadwal & SOP, serta Theme Editor.

---

## 2. Persiapan Sebelum Menjalankan

1. **Node.js v20 atau lebih baru** (disarankan Node.js 20 LTS / 22 LTS).
2. **Git** dan **npm** (bawaan Node.js).
3. *(Opsional untuk testing kamera QR & instalasi PWA di HP)*: Browser mewajibkan **HTTPS** untuk akses kamera & PWA (kecuali `http://localhost:3000` di perangkat lokal). Untuk testing lewat HP di jaringan lokal, gunakan HTTPS tunnel/reverse proxy seperti Cloudflare Tunnel atau ngrok.

---

## 3. Cara Menjalankan Setelah Clone dari GitHub (1 Command)

```bash
git clone <URL_REPOSITORY_GITHUB_ANDA>
cd <NAMA_FOLDER_PROYEK>
node scripts/start.mjs
```

> Jika dependensi `node_modules` sudah terpasang, Anda juga dapat menjalankan `npm run boot`.

Perintah `node scripts/start.mjs` akan otomatis menjalankan:
1. Pengecekan versi Node.js (minimal v20).
2. Pembuatan file `.env` otomatis dari `.env.example` dengan mode **SQLite** siap pakai serta `PIN_PEPPER` dan `JWT_SECRET` acak lokal (agar sesi PWA User tetap awet meski server di-restart).
3. Pemasangan dependensi (`npm install`) jika `node_modules` belum ada.
4. Menjalankan server Full-Stack (`npm run dev`) di port **3000** hingga muncul tautan:
   - **Web Admin & Login Utama:** `http://localhost:3000/`
   - **Portal User & Install PWA:** `http://localhost:3000/portal`

*(Untuk mode produksi dengan PostgreSQL, ubah `DB_CLIENT=postgres`, `DB_HOST`, `DB_NAME`, `DB_USER`, dan `DB_PASSWORD` pada `.env`, lalu jalankan `npm run build && npm run start`.)*

---

## 4. Cara Install & Pakai PWA Karyawan / User

1. Buka alamat **`/portal`** di Chrome (Android/Desktop) atau Safari (iPhone).
2. Login **minimal satu kali** sebagai User (contoh demo: ID `EMP-001` + PIN `1111`, atau `user1` / `user1234`).
3. Klik **Install App** pada header Portal User (atau lewat menu browser → **Tambahkan ke layar utama**).
4. Setelah terpasang, **tekan dan tahan ikon aplikasi "Absensi"**, lalu pilih **Scan QR Absensi** untuk langsung membuka kamera dan memindai QR 60 detik di Kiosk.

---

## 5. Download & Install Aplikasi (Android `.apk` & Desktop `.exe`)

### A. Aplikasi Mobile Android (`.apk` — Khusus Asisten / User)

Unduh file installer **APK Android** langsung melalui halaman build Expo berikut:

- **Link Download APK:** https://expo.dev/accounts/chidz/projects/absensi-aslab-mobile/builds/bfa7e5e0-c91a-40f2-86a7-7dffdc809fc2

**Cara install di HP Android:**
1. Buka link di atas melalui browser di HP Android.
2. Klik tombol **Install / Download** untuk mengunduh file `.apk`.
3. Buka file `.apk` yang sudah terunduh; jika muncul peringatan keamanan, aktifkan izin **Install dari sumber tidak dikenal** (*Install unknown apps*) untuk browser Anda.
4. Selesaikan instalasi, lalu buka aplikasi **Absensi** dan login dengan akun Anda.

### B. Aplikasi Desktop Windows (`.exe` — Khusus Admin)

Versi desktop membungkus panel **Admin** (`https://absensi-kita-three.vercel.app/login-admin`) secara ringan menggunakan **Tauri v2 + Edge WebView2** (~3–5 MB), langsung mengarah ke halaman login Admin (terpisah dari portal user biasa).

**Cara mendapatkan file `.exe` (melalui GitHub Actions):**
1. Buka repository GitHub Anda, lalu masuk ke tab **Actions**.
2. Di daftar kiri, pilih workflow **Build Windows Desktop (.exe)**.
3. Klik tombol **Run workflow** (jika belum pernah dijalankan) dan tunggu hingga selesai (~3–5 menit, bertanda centang hijau).
4. Buka hasil run yang sudah selesai, lalu gulir ke bagian **Artifacts** di bagian bawah halaman.
5. Unduh salah satu file sesuai kebutuhan:
   - **`Open-Attendance-Installer-Windows`** — installer Windows (`*_x64-setup.exe`).
   - **`Open-Attendance-Portable-Windows`** — versi portabel langsung jalan tanpa install (`Open-Attendance-Portable.exe`).
6. **Ekstrak file `.zip` yang terunduh** (klik kanan → **Extract All...**) karena GitHub Actions selalu membungkus artifact dalam format `.zip`, lalu jalankan file **`.exe`** di dalamnya.

> **Catatan Pembaruan:** Setiap kali ada update UI/fitur web yang di-push ke GitHub dan selesai di-deploy ke Vercel, tampilan di aplikasi desktop `.exe` akan **otomatis ikut terupdate** (cukup refresh / tekan `F5` atau `Ctrl+R`) tanpa perlu mengunduh ulang `.exe`.

*(Untuk panduan build lokal di Windows, lihat [src-tauri/README.md](./src-tauri/README.md).)*

---

## 6. Akun Demo & Panduan Uji Cepat

- **Admin Awal:** Saat database pertama kali jalan, buka `/` lalu buat username & password Admin awal (min. 8 karakter).
- **Akun Demo User:**
  - ID `EMP-001` | PIN `1111` | RFID `RFID-001` | Username `user1` & Password `user1234`
  - ID `EMP-002` | PIN `2222` | RFID `RFID-002`
  - ID `EMP-003` | PIN `3333` | RFID `RFID-003`
- **Reset Kunci Perangkat:** Panel Admin → **Data Anggota** → **Edit** → tab **Data Karyawan/Siswa/Mahasiswa** → **Reset Kunci Perangkat**.
- **Aktifkan Hari Sabtu/Minggu untuk Testing:** Panel Admin → **Jadwal & SOP** → centang hari **Sabtu/Minggu** dan atur jam tutup → **Simpan Jadwal & SOP**.

Untuk detail tambahan terkait struktur & konfigurasi, lihat juga [SETUP.md](./SETUP.md).
