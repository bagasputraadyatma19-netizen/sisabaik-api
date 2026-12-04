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
  throw new Error("Uji hanya boleh menggunakan server dan database lokal.");
}

const password = randomBytes(18).toString("hex");
const suffix = `${Date.now()}-${randomBytes(3).toString("hex")}`;
const marker = `Workflow ${suffix}`;

const emailPenyedia = `workflow.penyedia.${suffix}@example.test`;
const emailPembeli = `workflow.pembeli.${suffix}@example.test`;
const emailPembeli2 = `workflow.pembeli2.${suffix}@example.test`;

let checks = 0;
const bukti = {
  penawaran: [],
  pesanan: [],
};

async function api(path, method = "GET", body, token) {
  const headers = {};

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(new URL(path, base), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });

  const text = response.status === 204 ? "" : await response.text();
  let hasil = null;

  if (text) {
    try {
      hasil = JSON.parse(text);
    } catch {
      throw new Error(`Respons bukan JSON: HTTP ${response.status}, ${path}`);
    }
  }

  return {
    status: response.status,
    body: hasil,
  };
}

function status(response, expected, keterangan) {
  assert.equal(
    response.status,
    expected,
    `${keterangan}: HTTP ${response.status}, diharapkan ${expected}; ` +
      `code=${response.body?.error?.code ?? "-"}`,
  );
  checks++;
}

function sama(actual, expected, keterangan) {
  assert.equal(actual, expected, keterangan);
  checks++;
}

function benar(value, keterangan) {
  assert.ok(value, keterangan);
  checks++;
}

async function login(email) {
  const response = await api("/api/auth/login", "POST", {
    email,
    kataSandi: password,
  });

  status(response, 200, `Login ${email}`);

  benar(
    Boolean(response.body?.data?.accessToken),
    "Login harus menghasilkan accessToken.",
  );

  return response.body.data;
}

async function buatPembeli(email, nama) {
  const response = await api("/api/auth/registrasi", "POST", {
    namaLengkap: nama,
    email,
    kataSandi: password,
  });

  status(response, 201, `Registrasi ${nama}`);

  sama(
    response.body.data.peran,
    "pembeli",
    "Akun harus memiliki peran pembeli.",
  );

  return login(email);
}

async function buatPenyedia() {
  const response = await api(
    "/api/auth/registrasi-penyedia",
    "POST",
    {
      namaLengkap: "Penyedia Workflow Uji",
      email: emailPenyedia,
      kataSandi: password,
      namaUsaha: `Dapur ${suffix}`,
      alamat: "Jl. Kampus No. 8, Padang",
      nomorTelepon: "+6281234567890",
    },
  );

  status(response, 201, "Registrasi penyedia");

  const sesi = await login(emailPenyedia);

  await verifikasiPenyedia(pool, emailPenyedia);

  const cek = await api(
    "/api/auth/saya",
    "GET",
    undefined,
    sesi.accessToken,
  );

  status(cek, 200, "Pemeriksaan akun penyedia");

  sama(
    cek.body.data.statusVerifikasi,
    "terverifikasi",
    "Penyedia harus sudah terverifikasi.",
  );

  return sesi;
}

async function buatPenawaran(token, nama, stok) {
  const response = await api(
    "/api/penawaran",
    "POST",
    {
      nama: `${marker} ${nama}`,
      kategori: "roti",
      hargaNormal: 10000,
      hargaPenawaran: 5000,
      stok,
      satuan: "paket",
      status: "aktif",
      berakhirPada: new Date(
        Date.now() + 86400000,
      ).toISOString(),
    },
    token,
  );

  status(response, 201, `Membuat penawaran ${nama}`);

  const id = response.body.data.id;
  bukti.penawaran.push(id);

  return id;
}

async function buatPesanan(token, penawaranId, kuantitas = 1) {
  const response = await api(
    "/api/pesanan",
    "POST",
    {
      items: [{ penawaranId, kuantitas }],
    },
    token,
  );

  status(response, 201, "Membuat pesanan");

  const id = response.body.data.id;
  bukti.pesanan.push(id);

  return id;
}

async function aksi(token, pesananId, data, expected = 200) {
  const response = await api(
    `/api/pesanan/${pesananId}/aksi`,
    "POST",
    data,
    token,
  );

  status(response, expected, `Aksi ${data.aksi}`);
  return response;
}

async function cekStok(penawaranId) {
  const result = await pool.query(
    "SELECT stok, status FROM penawaran WHERE id = $1",
    [penawaranId],
  );

  benar(result.rows.length === 1, "Penawaran harus ditemukan di database.");

  return {
    stok: Number(result.rows[0].stok),
    status: result.rows[0].status,
  };
}

async function cekPesanan(pesananId) {
  const result = await pool.query(
    `SELECT status, status_pembayaran, jenis_pembatalan
     FROM pesanan
     WHERE id = $1`,
    [pesananId],
  );

  benar(result.rows.length === 1, "Pesanan harus ditemukan di database.");

  return result.rows[0];
}

try {
  // 1. Pastikan database yang digunakan benar.
  const db = await pool.query("SELECT current_database() AS nama");

  sama(
    db.rows[0].nama,
    "sisabaik_dev",
    "Database harus sisabaik_dev.",
  );

  // 2. Buat akun uji.
  const penyedia = await buatPenyedia();

  const pembeli = await buatPembeli(
    emailPembeli,
    "Pembeli Workflow Uji",
  );

  const pembeli2 = await buatPembeli(
    emailPembeli2,
    "Pembeli Workflow Uji Dua",
  );

  // 3. Uji pembatalan oleh pembeli dan pengembalian stok.
  const offerBatal = await buatPenawaran(
    penyedia.accessToken,
    "Pembatalan Pembeli",
    5,
  );

  const orderBatal = await buatPesanan(
    pembeli.accessToken,
    offerBatal,
    2,
  );

  sama(
    (await cekStok(offerBatal)).stok,
    3,
    "Stok harus berkurang setelah pesanan dibuat.",
  );

  await aksi(
    pembeli.accessToken,
    orderBatal,
    {
      aksi: "batal",
      alasan: "Pembeli membatalkan pesanan uji.",
    },
  );

  sama(
    (await cekPesanan(orderBatal)).status,
    "dibatalkan",
    "Pesanan pembeli harus dibatalkan.",
  );

  sama(
    (await cekStok(offerBatal)).stok,
    5,
    "Stok harus kembali setelah pembeli membatalkan.",
  );

  // 4. Uji penolakan oleh penyedia dan pengembalian stok.
  const offerTolak = await buatPenawaran(
    penyedia.accessToken,
    "Penolakan Penyedia",
    4,
  );

  const orderTolak = await buatPesanan(
    pembeli.accessToken,
    offerTolak,
    1,
  );

  await aksi(
    penyedia.accessToken,
    orderTolak,
    {
      aksi: "tolak",
      alasan: "Pesanan ditolak untuk pengujian.",
    },
  );

  sama(
    (await cekPesanan(orderTolak)).status,
    "dibatalkan",
    "Pesanan yang ditolak harus berstatus dibatalkan.",
  );

  sama(
    (await cekStok(offerTolak)).stok,
    4,
    "Stok harus kembali setelah penyedia menolak.",
  );

  // 5. Uji alur konfirmasi sampai siap diambil.
  const offerSelesai = await buatPenawaran(
    penyedia.accessToken,
    "Penyelesaian Pesanan",
    3,
  );

  const orderSelesai = await buatPesanan(
    pembeli.accessToken,
    offerSelesai,
    1,
  );

  sama(
    (await cekPesanan(orderSelesai)).status,
    "menunggu-konfirmasi",
    "Status awal pesanan harus menunggu konfirmasi.",
  );

  // Penyedia tidak boleh langsung mengubah ke siap diambil.
  await aksi(
    penyedia.accessToken,
    orderSelesai,
    { aksi: "siap" },
    409,
  );

  // Pesanan belum boleh selesai sebelum dikonfirmasi.
  await aksi(
    penyedia.accessToken,
    orderSelesai,
    {
      aksi: "selesai",
      makananDiserahkan: true,
      pembayaranDiterima: true,
    },
    409,
  );

  await aksi(
    penyedia.accessToken,
    orderSelesai,
    { aksi: "konfirmasi" },
  );

  sama(
    (await cekPesanan(orderSelesai)).status,
    "dikonfirmasi",
    "Status harus berubah menjadi dikonfirmasi.",
  );

  await aksi(
    penyedia.accessToken,
    orderSelesai,
    { aksi: "siap" },
  );

  sama(
    (await cekPesanan(orderSelesai)).status,
    "siap-diambil",
    "Status harus berubah menjadi siap diambil.",
  );

  // 6. Uji syarat serah terima dan pembayaran.
  await aksi(
    penyedia.accessToken,
    orderSelesai,
    {
      aksi: "selesai",
      makananDiserahkan: false,
      pembayaranDiterima: true,
    },
    400,
  );

  await aksi(
    penyedia.accessToken,
    orderSelesai,
    {
      aksi: "selesai",
      makananDiserahkan: true,
      pembayaranDiterima: false,
    },
    400,
  );

  let kondisi = await cekPesanan(orderSelesai);

  sama(
    kondisi.status,
    "siap-diambil",
    "Kegagalan validasi tidak boleh mengubah status pesanan.",
  );

  sama(
    kondisi.status_pembayaran,
    "belum-dibayar",
    "Pembayaran belum boleh berubah.",
  );

  // Penyelesaian yang memenuhi seluruh persyaratan.
  await aksi(
    penyedia.accessToken,
    orderSelesai,
    {
      aksi: "selesai",
      makananDiserahkan: true,
      pembayaranDiterima: true,
    },
  );

  kondisi = await cekPesanan(orderSelesai);

  sama(
    kondisi.status,
    "selesai",
    "Pesanan harus berhasil diselesaikan.",
  );

  sama(
    kondisi.status_pembayaran,
    "dibayar",
    "Pembayaran harus tercatat sebagai dibayar.",
  );

  // 7. Uji dua pembeli memesan stok terakhir bersamaan.
  const offerKonkurensi = await buatPenawaran(
    penyedia.accessToken,
    "Konkurensi Stok Terakhir",
    1,
  );

  const hasil = await Promise.all([
    api(
      "/api/pesanan",
      "POST",
      { items: [{ penawaranId: offerKonkurensi, kuantitas: 1 }] },
      pembeli.accessToken,
    ),
    api(
      "/api/pesanan",
      "POST",
      { items: [{ penawaranId: offerKonkurensi, kuantitas: 1 }] },
      pembeli2.accessToken,
    ),
  ]);

  const kode = hasil.map((item) => item.status).sort((a, b) => a - b);

  sama(
    kode[0],
    201,
    "Satu pembeli harus berhasil memesan stok terakhir.",
  );

  sama(
    kode[1],
    409,
    "Pembeli kedua harus ditolak karena stok habis.",
  );

  const berhasil = hasil.find((item) => item.status === 201);

  benar(
    Boolean(berhasil?.body?.data?.id),
    "Pesanan yang berhasil harus memiliki ID.",
  );

  bukti.pesanan.push(berhasil.body.data.id);

  const stokAkhir = await cekStok(offerKonkurensi);

  sama(
    stokAkhir.stok,
    0,
    "Stok akhir harus tepat nol.",
  );

  sama(
    stokAkhir.status,
    "habis",
    "Status penawaran harus habis.",
  );

  const jumlahDetail = await pool.query(
    `SELECT COUNT(*)::int AS jumlah
     FROM detail_pesanan
     WHERE penawaran_id = $1`,
    [offerKonkurensi],
  );

  sama(
    jumlahDetail.rows[0].jumlah,
    1,
    "Hanya satu transaksi yang boleh mengambil stok terakhir.",
  );

  console.log("");
  console.log(`PASS: ${checks} pemeriksaan dan assertion.`);
  console.log("Seluruh skenario alur transaksi berhasil.");
  console.log("Akun uji dibuat dengan kata sandi acak.");
  console.log("Fixture transaksi dipertahankan untuk pemeriksaan.");
  console.log("Penawaran uji:", bukti.penawaran.join(", "));
  console.log("Pesanan uji:", bukti.pesanan.join(", "));
} catch (error) {
  console.error("");
  console.error("FAIL:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
