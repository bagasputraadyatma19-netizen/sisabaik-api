
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { pool } from "../src/db/pool.js";
import { verifikasiPenyedia } from "./verifikasi-penyedia.js";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const tujuan = new URL(base);

if (
  tujuan.protocol !== "http:" ||
  !["localhost", "127.0.0.1"].includes(tujuan.hostname) ||
  !["localhost", "127.0.0.1"].includes(process.env.PGHOST) ||
  process.env.PGDATABASE !== "sisabaik_dev"
) {
  throw new Error("Uji ini hanya untuk HTTP dan database praktikum lokal.");
}

const acak = randomBytes(18).toString("hex");
const marker = `Uji C7 ${Date.now()}-${acak.slice(0, 6)}`;
const suffix = acak.slice(0, 12);
const password = randomBytes(18).toString("hex");

const emailRina = `rina.c7.${suffix}@example.test`;
const emailBudi = `budi.c7.${suffix}@example.test`;
const emailSiti = `siti.c7.${suffix}@example.test`;

let checks = 0;

async function api(method, path, payload, token, expected) {
  const headers = {};

  if (payload !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(new URL(path, base), {
    method,
    headers,
    body: payload === undefined ? undefined : JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });

  const raw = response.status === 204 ? "" : await response.text();
  let body = null;

  if (raw) {
    try {
      body = JSON.parse(raw);
    } catch {
      throw new Error(`Respons bukan JSON: ${method} ${path}`);
    }
  }

  assert.equal(
    response.status,
    expected,
    `${method} ${path}: HTTP ${response.status}, diharapkan ${expected}; ` +
      `code=${body?.error?.code ?? "-"}`,
  );

  checks++;
  console.log(`PASS ${method} ${path} -> ${expected}`);

  return {
    body,
    location: response.headers.get("location"),
  };
}

function sama(actual, expected, message) {
  assert.equal(actual, expected, message);
  checks++;
}

function benar(value, message) {
  assert.ok(value, message);
  checks++;
}

async function login(email) {
  const hasil = await api(
    "POST",
    "/api/auth/login",
    { email, kataSandi: password },
    undefined,
    200,
  );

  benar(
    Boolean(hasil.body?.data?.accessToken),
    "Login harus menghasilkan accessToken.",
  );

  return hasil.body.data;
}

async function buatPenyedia(email, nama) {
  await api(
    "POST",
    "/api/auth/registrasi-penyedia",
    {
      namaLengkap: nama,
      email,
      kataSandi: password,
      namaUsaha: `Dapur ${nama}`,
      alamat: "Jl. Kampus No. 8, Padang",
      nomorTelepon: "+6281234567890",
    },
    undefined,
    201,
  );

  await verifikasiPenyedia(pool, email);

  return login(email);
}

try {
  // 1. Pemeriksaan endpoint dan validasi katalog.
  await api("GET", "/api/health", undefined, undefined, 200);
  await api("GET", "/api/penawaran?page=0", undefined, undefined, 400);
  await api("GET", "/api/penawaran?limit=51", undefined, undefined, 400);
  await api("GET", "/api/penawaran?q=roti&q=nasi", undefined, undefined, 400);
  await api("GET", "/api/penawaran/abc", undefined, undefined, 400);
  await api(
    "GET",
    "/api/penawaran/9223372036854775807",
    undefined,
    undefined,
    404,
  );

  // 2. Buat akun pengujian.
  const rina = await buatPenyedia(emailRina, "Rina C7");
  const budi = await buatPenyedia(emailBudi, "Budi C7");

  await api(
    "POST",
    "/api/auth/registrasi",
    {
      namaLengkap: "Siti C7",
      email: emailSiti,
      kataSandi: password,
    },
    undefined,
    201,
  );

  const siti = await login(emailSiti);

  // 3. Siapkan payload penawaran.
  const payload = {
    nama: marker,
    kategori: "roti",
    hargaNormal: 10000,
    hargaPenawaran: 5000,
    stok: 2,
    satuan: "paket",
    status: "aktif",
    berakhirPada: new Date(Date.now() + 86400000).toISOString(),
  };

  // Harga penawaran tidak boleh melebihi harga normal.
  await api(
    "POST",
    "/api/penawaran",
    { ...payload, hargaPenawaran: 20000 },
    rina.accessToken,
    400,
  );

  // 4. CRUD penawaran penyedia pertama.
  const dibuat = await api(
    "POST",
    "/api/penawaran",
    payload,
    rina.accessToken,
    201,
  );

  const a = dibuat.body.data;
  const idA = a.id;

  sama(String(a.penyediaId), String(rina.pengguna.penyediaId));
  sama(dibuat.location, `/api/penawaran/${idA}`);

  await api(
    "PUT",
    `/api/penawaran/${idA}`,
    { nama: "Tidak lengkap" },
    rina.accessToken,
    400,
  );

  const updated = await api(
    "PUT",
    `/api/penawaran/${idA}`,
    { ...payload, nama: `${marker} diperbarui` },
    rina.accessToken,
    200,
  );

  sama(updated.body.data.id, idA);
  sama(
    String(updated.body.data.penyediaId),
    String(rina.pengguna.penyediaId),
  );

  // 5. Pencarian dan filter katalog publik.
  const cari = await api(
    "GET",
    `/api/penawaran?q=${encodeURIComponent(marker)}&limit=1&page=1`,
    undefined,
    undefined,
    200,
  );

  sama(cari.body.meta.jumlah, 1);
  sama(cari.body.data.length, 1);

  const gabungan = await api(
    "GET",
    `/api/penawaran?q=${encodeURIComponent(marker)}&kategori=roti&status=aktif&tersedia=true`,
    undefined,
    undefined,
    200,
  );

  sama(gabungan.body.meta.jumlah, 1);
  sama(gabungan.body.data[0].id, idA);

  const kosong = await api(
    "GET",
    `/api/penawaran?q=${encodeURIComponent(marker)}&limit=1&page=2`,
    undefined,
    undefined,
    200,
  );

  sama(kosong.body.meta.jumlah, 1);
  sama(kosong.body.data.length, 0);

  const injeksi = await api(
    "GET",
    `/api/penawaran?q=${encodeURIComponent("' OR 1=1 --")}`,
    undefined,
    undefined,
    200,
  );

  sama(injeksi.body.meta.jumlah, 0);

  // 6. Penawaran kedua dari penyedia berbeda.
  const kedua = await api(
    "POST",
    "/api/penawaran",
    { ...payload, nama: `${marker} kedua` },
    budi.accessToken,
    201,
  );

  const idB = kedua.body.data.id;

  // 7. Pembeli tidak boleh mengelola penawaran.
  await api(
    "POST",
    "/api/penawaran",
    payload,
    siti.accessToken,
    403,
  );

  // 8. Pesanan lintas penyedia harus ditolak.
  const awalPesanan = await api(
    "GET",
    "/api/pesanan?limit=1",
    undefined,
    siti.accessToken,
    200,
  );

  const jumlahAwal = awalPesanan.body.meta.jumlah;

  const lintas = await api(
    "POST",
    "/api/pesanan",
    {
      items: [
        { penawaranId: idA, kuantitas: 1 },
        { penawaranId: idB, kuantitas: 1 },
      ],
    },
    siti.accessToken,
    409,
  );

  sama(lintas.body.error.code, "MIXED_PROVIDER");

  // Stok tidak cukup harus ditolak.
  const kurang = await api(
    "POST",
    "/api/pesanan",
    {
      items: [{ penawaranId: idA, kuantitas: 999 }],
    },
    siti.accessToken,
    409,
  );

  sama(kurang.body.error.code, "INSUFFICIENT_STOCK");

  const setelahGagal = await api(
    "GET",
    "/api/pesanan?limit=1",
    undefined,
    siti.accessToken,
    200,
  );

  sama(setelahGagal.body.meta.jumlah, jumlahAwal);

  const tetap = await api(
    "GET",
    `/api/penawaran/${idA}`,
    undefined,
    undefined,
    200,
  );

  sama(tetap.body.data.stok, 2);

  // 9. Pesanan valid.
  const order = await api(
    "POST",
    "/api/pesanan",
    {
      items: [{ penawaranId: idA, kuantitas: 2 }],
    },
    siti.accessToken,
    201,
  );

  const orderId = order.body.data.id;

  sama(Number(order.body.data.total), 10000);
  sama(Number(order.body.data.nilaiStokTerselamatkan), 20000);
  sama(order.location, `/api/pesanan/${orderId}`);

  const setelahBerhasil = await api(
    "GET",
    "/api/pesanan?limit=1",
    undefined,
    siti.accessToken,
    200,
  );

  sama(setelahBerhasil.body.meta.jumlah, jumlahAwal + 1);

  // 10. Stok habis dan snapshot harga.
await api(
  "GET",
  `/api/penawaran/${idA}`,
  undefined,
  undefined,
  404,
);
  await api(
    "PUT",
    `/api/penawaran/${idA}`,
    {
      ...payload,
      hargaNormal: 20000,
      hargaPenawaran: 8000,
      stok: 0,
      status: "habis",
    },
    rina.accessToken,
    200,
  );

  const snapshot = await api(
    "GET",
    `/api/pesanan/${orderId}`,
    undefined,
    siti.accessToken,
    200,
  );

  sama(Number(snapshot.body.data.items[0].hargaSatuan), 5000);
  sama(Number(snapshot.body.data.total), 10000);

  // 11. Penawaran yang sudah memiliki transaksi tidak boleh dihapus.
  await api(
    "DELETE",
    `/api/penawaran/${idA}`,
    undefined,
    rina.accessToken,
    409,
  );

  // 12. Penawaran kedua belum memiliki transaksi, boleh dihapus.
  await api(
    "DELETE",
    `/api/penawaran/${idB}`,
    undefined,
    budi.accessToken,
    204,
  );

  await api(
    "GET",
    `/api/penawaran/${idB}`,
    undefined,
    undefined,
    404,
  );

  console.log(`PASS: ${checks} pemeriksaan HTTP dan assertion.`);
  console.log(`Bukti: penawaran ${idA}, pesanan ${orderId}.`);
  console.log("Tiga akun uji dibuat dengan kata sandi acak yang tidak dicetak.");
  console.log("Fixture transaksi dipertahankan untuk pemeriksaan lanjutan.");
} catch (error) {
  console.error("FAIL:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
