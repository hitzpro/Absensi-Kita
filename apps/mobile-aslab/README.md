# Absensi Aslab — Aplikasi Android (Expo / React Native)

Aplikasi mobile Android native untuk Asisten Lab yang terhubung langsung ke API dan database yang sama dengan versi web (`https://absensi-kita-three.vercel.app/api/v1`).

Untuk pengguna **iOS (iPhone)**, tetap gunakan versi **PWA** melalui Safari (`Share` → `Add to Home Screen`) pada halaman `/portal`.

## Fitur
- **Login Asisten** menggunakan username & password terdaftar (terkunci aman ke perangkat).
- **Login Sidik Jari / Pengenalan Wajah** (`expo-local-authentication` + penyimpanan token perangkat terenkripsi via `expo-secure-store`, tanpa menyimpan password asli di HP).
- **Reset Password** langsung dari layar login (mengirim notifikasi ke Dashboard Admin).
- **Scan QR Absensi Native** berbentuk kotak 1:1 dengan fitur lampu flash & status instan (*Tepat Waktu* / *Terlambat*).
- **Riwayat terbaru** & status libur otomatis hari Minggu.

## Cara Build File `.apk` (Android Installer)

1. Masuk ke folder aplikasi mobile, bersihkan cache/lockfile lama, lalu install dependensi:
   ```bash
   cd apps/mobile-aslab
   rm -rf node_modules package-lock.json
   npm install
   npx expo-doctor
   ```
2. Jika URL Vercel kamu berbeda, ubah nilai `EXPO_PUBLIC_API_BASE_URL` di `eas.json` dan `extra.apiBaseUrl` di `app.json`.
3. Login ke akun Expo (gratis) dan install EAS CLI:
   ```bash
   npm install -g eas-cli
   eas login
   ```
4. Build file installer **`.apk`** dengan cache bersih:
   ```bash
   eas build --platform android --profile preview --clear-cache
   ```
5. Setelah selesai, EAS akan menampilkan tautan download file `.apk` yang bisa langsung dibagikan dan dipasang di HP Android asisten lab.

## Uji Coba Cepat (Development)
```bash
cd apps/mobile-aslab
npm install
npx expo start
```
Scan QR di terminal menggunakan aplikasi **Expo Go** di HP Android (untuk sensor biometrik dan izin kamera penuh, disarankan uji dari hasil build `.apk` `preview`).
