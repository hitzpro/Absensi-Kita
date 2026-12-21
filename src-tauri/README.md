# Desktop App (Tauri v2 · Windows `.exe`)

Folder ini membungkus halaman **Admin** dari **https://absensi-kita-three.vercel.app/login-admin** menjadi aplikasi desktop Windows yang ringan (menggunakan **Rust + Tauri v2 + Edge WebView2**).

- Ukuran `.exe` jauh lebih ringan dibanding Electron (umumnya ~3–5 MB).
- Setiap kali Anda push perubahan ke GitHub dan Vercel selesai deploy, versi desktop **otomatis ikut terupdate** tanpa perlu rebuild `.exe` ulang.

## Cara Build `.exe` (Tanpa Install Rust di Laptop)

1. Push folder `src-tauri/`, `desktop-fallback/`, dan `.github/workflows/build-desktop.yml` ke GitHub.
2. Buka tab **Actions** di repository GitHub Anda.
3. Pilih workflow **Build Windows Desktop (.exe)** lalu klik **Run workflow**.
4. Setelah selesai (~3–5 menit), download salah satu artifact:
   - **Open-Attendance-Installer-Windows** — file installer (`*_x64-setup.exe`).
   - **Open-Attendance-Portable-Windows** — file langsung jalan tanpa install (`Open-Attendance-Portable.exe`).

## Build Lokal (Opsional)

Jika Rust dan Build Tools C++ Windows sudah terpasang:

```bash
npx --yes @tauri-apps/cli@2 icon public/pwa-512x512.png -o src-tauri/icons
npx --yes @tauri-apps/cli@2 build --bundles nsis
```

Hasil build berada di `src-tauri/target/release/bundle/nsis/`.
