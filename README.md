# SisaBaik API

SisaBaik adalah aplikasi untuk membantu penyaluran makanan berlebih agar dapat dimanfaatkan dan mengurangi pemborosan makanan.

## Teknologi

- Node.js
- Express.js
- PostgreSQL
- Vue 3
- Vite
- HTML, CSS, dan JavaScript

## Fitur

- Registrasi dan login pengguna
- Autentikasi dan otorisasi berdasarkan peran (RBAC)
- Registrasi dan verifikasi penyedia makanan
- Pengelolaan penawaran makanan
- Pemesanan makanan
- Dashboard pengguna
- Pengelolaan profil penyedia
- Pengelolaan dan pembaruan status pesanan

## Persyaratan

- Node.js versi 22 atau lebih baru
- npm
- PostgreSQL
- Database PostgreSQL yang sudah disiapkan

## Konfigurasi

1. Instal dependensi backend:
   npm ci
2. Salin .env.example menjadi .env.
3. Sesuaikan konfigurasi database dan JWT secret pada .env.
4. Pastikan database PostgreSQL sudah tersedia.

Untuk konfigurasi database cloud, gunakan .env.cloud.example sebagai referensi. Jangan mengunggah file .env atau kredensial database ke repositori.

## Inisialisasi Database

Setelah konfigurasi .env dan database PostgreSQL tersedia, jalankan:

    npm run db:init

Untuk menerapkan migrasi database:

    npm run db:migrate

Perintah inisialisasi dan migrasi cloud menggunakan konfigurasi terpisah dan hanya dijalankan sesuai kebutuhan deployment.

## Menjalankan Aplikasi

Jalankan server backend dari root repositori:

    npm run dev

Buka aplikasi melalui:

http://127.0.0.1:3000

## Frontend Vue

Frontend menggunakan Vue 3 dan Vite serta terintegrasi dengan API backend Express.

Instal dependensi frontend:

    npm --prefix frontend ci

Menjalankan frontend dalam mode development:

    npm --prefix frontend run dev

Membangun frontend untuk produksi:

    npm run build

Build frontend menghasilkan aset produksi di frontend/dist. Backend dapat menyajikan hasil build tersebut ketika tersedia.

## Pengujian

Beberapa perintah pengujian yang tersedia:

    npm run auth:test
    npm run workflow:test
    npm run deploy:test
    node --env-file=.env scripts/uji-api.js
    node --env-file=.env scripts/uji-foto.js
    node --env-file=.env scripts/uji-transparansi.js

Pastikan konfigurasi database sudah benar sebelum menjalankan pengujian yang membutuhkan koneksi database.

## Struktur Proyek

- database/ : skema dan migrasi database
- frontend/ : aplikasi frontend Vue
- scripts/ : skrip inisialisasi dan pengujian
- src/ : kode backend, controller, service, dan middleware
- docs/ : dokumentasi proyek dan hasil pengujian
- server.js : titik masuk server

## Keamanan

- Password pengguna disimpan menggunakan hashing.
- Autentikasi menggunakan JSON Web Token (JWT).
- Koneksi database cloud menggunakan SSL.
- Helmet digunakan untuk pengamanan HTTP headers.
- Endpoint API dilengkapi validasi input dan pembatasan akses.
- File konfigurasi rahasia tidak disertakan dalam repositori.
