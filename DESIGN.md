# DESIGN.md — Standarisasi Desain Mode Aslab

Dokumen ini menetapkan aturan desain resmi untuk aplikasi absensi & penugasan Asisten Lab. Seluruh aturan palet warna, tipografi, tekstur latar, komponen, dan ilustrasi di bawah ini aktif secara otomatis saat **Mode Aslab** diaktifkan.

---

## 1. Palet Warna Resmi (60-30-10)

Mengacu pada palet warna utama:

| Token | Hex | Peran Visual | Rasio |
| --- | --- | --- | --- |
| **Warm Linen** (`--color-surface`) | `#F4F0EB` | Kanvas utama halaman & latar ruang kerja | ~60% |
| **Alabaster Surface** (`--color-bg`) | `#FCFBF9` | Permukaan panel, form, modal, sidebar | ~20% |
| **Dusty Rose** (`--color-blush`) | `#D5B0B0` | Aksen lembut, sorotan hangat, tekstur latar, border lembut | ~10% |
| **Muted Indigo** (`--color-secondary`) | `#3B3B5E` | Teks sekunder, state hover aksi utama, sub-heading | ~5% |
| **Deep Midnight Navy** (`--color-accent` / `--color-text`) | `#1A1D46` | Teks utama, heading, tombol aksi primer (CTA) | ~5% |

### Penyesuaian Kontras Teks (WCAG AA)
- **Teks utama di atas `#F4F0EB` / `#FCFBF9`**: `#1A1D46` (rasio kontras > 12:1).
- **Teks sekunder / deskripsi**: `#3B3B5E` (rasio kontras > 8:1).
- **Teks label / metadata halus**: `#666685` (rasio kontras > 4.6:1).
- **Teks di atas tombol `#1A1D46`**: `#F4F0EB` (hangat, tidak silau).
- **Garis pemisah halus (`--color-border`)**: `#E3DBD2` (turunan hangat dari `#F4F0EB` + `#D5B0B0`).
- **Garis tegas / fokus (`--color-border-strong`)**: `#3B3B5E`.

### Warna Semantik (Selalu disertai teks atau ikon)
- **Success (Hadir / Tepat Waktu)**: `#1E7E4D` di atas `#ECF7F0` (border `#B9E3CA`).
- **Warning (Jam Kos / Libur / Perhatian)**: `#A66318` di atas `#FDF5E8` (border `#EBD1A7`).
- **Danger (Terlambat / Error)**: `#B83B48` di atas `#FBEFF0` (border `#EBC2C6`).
- **Info**: `#3B3B5E` di atas `#EFEFF6` (border `#CFCFE3`).

---

## 2. Tipografi & Numerik

- **Display & Heading (`--font-display`)**: `Plus Jakarta Sans` (SemiBold 600 / Bold 700, `tracking-tight`, `text-wrap: balance`).
- **Body & UI (`--font-sans`)**: `DM Sans` (Regular 400 / Medium 500, tinggi baris 1.5–1.6).
- **Jam, Tanggal, & Angka Statistik (`--font-mono`)**: `JetBrains Mono` dengan `font-variant-numeric: tabular-nums` agar kolom angka sejajar presisi tanpa bergeser.
- Tidak menggunakan huruf kapital semua (*all-caps*) pada heading panjang atau label utama.

---

## 3. Tekstur & Atmosfer Halaman Login

- Latar halaman login **tidak polos**: memadukan kanvas `#F4F0EB` dengan pola titik arsitektural halus (`radial-gradient` dari `#3B3B5E` 10% opacity) serta sapuan cahaya radial lembut berwarna `#D5B0B0` (Dusty Rose) dan `#3B3B5E` (Indigo) pada sudut diagonal.
- Hanya menampilkan **satu kartu login utama** di tengah layar tanpa bilah navigasi atas, jam, atau tombol tab pemindah role:
  - `/` (default): Login **Asisten Lab**.
  - `/login-admin`: Login **Administrator** (dilengkapi sakelar **Mode Aslab** khusus admin).
- Tombol **Masuk** menggunakan teks bersih tanpa ikon.

---

## 4. Arsitektur Komponen & Tata Letak

- **Tanpa Kartu Bersarang**: Hindari meletakkan kartu ber-border di dalam kartu lain. Gunakan jarak ruang kosong (*whitespace*) dan garis pemisah tipis 1px.
- **Statistik Dashboard Tanpa Kontainer Kartu**:
  - Desktop: Susunan `flex` horizontal langsung menampilkan label & angka besar `tabular-nums`, dipisahkan oleh garis vertikal tipis (`1px solid var(--color-border)`).
  - Mobile: Carousel otomatis tanpa kontainer kotak kartu, cukup tipografi angka yang lapang dengan indikator titik minimalis.
- **Banner Absensi AT (Admin)**: Ditempatkan tepat di bawah top navbar pada Dashboard saat AT belum absen hari ini, menampilkan umpan balik instan (tepat waktu / terlambat) lalu menghilang otomatis setelah 5 detik.
- **Modal Assign 2-Section (Accordion)**:
  - Section 1 (*Jumlah Baris Praktikan 1–6*): otomatis menutup (*collapse*) setelah jumlah baris dipilih dan langsung membuka Section 2.
  - Section 2 (*Susunan Penugasan*): area scroll mandiri untuk daftar asisten & role.
  - Footer modal: `Reset Form` di kiri; `Auto Assign` (gaya `outline`) dan `Simpan Assign` (primer) di kanan.

---

## 5. Ilustrasi Karakter Gaya Storyset

Untuk menggantikan ikon generik pada momen penting antarmuka, digunakan ilustrasi karakter vektor datar bergaya Storyset yang serasi dengan palet `#F4F0EB` / `#D5B0B0` / `#3B3B5E` / `#1A1D46`:

1. **Login Character**: Mendampingi kartu login admin & asisten lab.
2. **Holiday Character**: Ditampilkan saat hari Minggu atau hari libur aktif pada Kiosk, Portal User, dan halaman Assign Admin.
3. **Off-Hours Character**: Ditampilkan pada halaman Assign saat waktu sistem berada di luar jam operasional shift (sebelum 07:30 atau sesudah 17:30 WIB).
4. **Empty State Character**: Ditampilkan saat data absensi, daftar asisten, atau arsip masih kosong.
5. **Error State Character**: Ditampilkan pada halaman error (403, 404, 429, 500, 503).

---

## 6. Performa & Caching

- Data aplikasi di-cache di sisi klien (*stale-while-revalidate*) agar perpindahan halaman instan tanpa memuat ulang dari awal.
- Permintaan awal (*bootstrap*) digabung dan hasil pembacaan pengaturan di-cache di server untuk memangkas latensi database.
