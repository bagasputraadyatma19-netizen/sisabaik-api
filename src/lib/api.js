import { createHash } from "node:crypto";
import sharp from "sharp";

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

const STATUS_PENAWARAN = new Set(["draft", "aktif", "habis", "kedaluwarsa"]);
const BATAS_ID_POSTGRES = 9223372036854775807n;
const BATAS_FOTO = 409600;

export const salah = (pesan) => {
  throw new HttpError(400, "VALIDATION_ERROR", pesan);
};

export function idValid(nilai, nama = "id") {
  if (typeof nilai === "number" && !Number.isSafeInteger(nilai)) {
    salah(`${nama} harus integer yang aman atau string digit.`);
  }

  if (!["string", "number"].includes(typeof nilai)) {
    salah(`${nama} wajib berupa ID positif.`);
  }

  const teks = String(nilai);

  if (!/^[1-9][0-9]{0,18}$/.test(teks)) {
    salah(`${nama} tidak valid.`);
  }

  if (BigInt(teks) > BATAS_ID_POSTGRES) {
    salah(`${nama} tidak valid.`);
  }

  return teks;
}

export function teksValid(nilai, nama, min, max) {
  if (typeof nilai !== "string") {
    salah(`${nama} wajib berupa teks.`);
  }

  const teks = nilai.trim();

  if (teks.length < min || teks.length > max) {
    salah(`${nama} harus ${min}-${max} karakter.`);
  }

  return teks;
}

export function angkaValid(nilai, nama, min, max) {
  if (!Number.isSafeInteger(nilai) || nilai < min || nilai > max) {
    salah(`${nama} wajib berupa integer ${min}-${max}.`);
  }

  return nilai;
}

export function objekValid(body, kolom) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    salah("Body wajib berupa object JSON.");
  }

  const adaKolomTidakDidukung = Object.keys(body).some(
    (kolomBody) => !kolom.includes(kolomBody),
  );

  if (adaKolomTidakDidukung) {
    salah("Body mengandung kolom yang tidak didukung.");
  }
}

export function halamanValid(query) {
  function bacaHalaman(nama, awal, max) {
    const nilai = query[nama] ?? String(awal);

    if (typeof nilai !== "string" || !/^[1-9][0-9]*$/.test(nilai)) {
      salah(`${nama} wajib integer positif; jangan kirim berulang.`);
    }

    return angkaValid(Number(nilai), nama, 1, max);
  }

  const page = bacaHalaman("page", 1, 10000);
  const limit = bacaHalaman("limit", 10, 50);

  return {
    page,
    limit,
    offset: (page - 1) * limit,
  };
}

export function metaHalaman(jumlah, paging) {
  return {
    jumlah,
    page: paging.page,
    limit: paging.limit,
    totalPages: Math.ceil(jumlah / paging.limit),
  };
}

export function filterValid(query) {
  const q = teksValid(query.q ?? "", "q", 0, 100);
  const kategori = teksValid(query.kategori ?? "", "kategori", 0, 40);
  const status = teksValid(query.status ?? "", "status", 0, 20);

  if (status && !STATUS_PENAWARAN.has(status)) {
    salah("status tidak dikenal.");
  }

  const tersedia = query.tersedia ?? "false";

  if (!["true", "false"].includes(tersedia)) {
    salah("tersedia hanya menerima true atau false.");
  }

  return {
    q,
    kategori,
    status,
    tersedia: tersedia === "true",
  };
}

function waktuValid(nilai) {
  const waktu = teksValid(nilai, "berakhirPada", 20, 35);

  const polaWaktu =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

  if (!polaWaktu.test(waktu)) {
    salah("berakhirPada wajib ISO 8601 dengan zona waktu.");
  }

  const tahun = Number(waktu.slice(0, 4));
  const bulan = Number(waktu.slice(5, 7));
  const hari = Number(waktu.slice(8, 10));

  const kabisat = tahun % 4 === 0 && (tahun % 100 !== 0 || tahun % 400 === 0);

  const hariBulan = [
    31,
    kabisat ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  if (bulan < 1 || bulan > 12 || hari < 1 || hari > hariBulan[bulan - 1]) {
    salah("Tanggal kalender tidak valid.");
  }

  const jam = Number(waktu.slice(11, 13));
  const menit = Number(waktu.slice(14, 16));
  const detik = Number(waktu.slice(17, 19));

  if (jam > 23 || menit > 59 || detik > 59) {
    salah("Jam tidak valid.");
  }

  const tanggal = new Date(waktu);

  if (!Number.isFinite(tanggal.getTime()) || tanggal <= new Date()) {
    salah("berakhirPada harus valid dan berada di masa depan.");
  }

  return tanggal.toISOString();
}

async function fotoValid(nilai) {
  if (nilai === null) {
    return {
      foto: null,
      fotoTipe: null,
      fotoHash: null,
    };
  }

  if (typeof nilai !== "string") {
    salah("foto wajib berupa Data URL atau null.");
  }

  const cocok =
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(
      nilai,
    );

  if (!cocok) {
    salah("Format foto harus JPEG, PNG, atau WebP yang valid.");
  }

  const fotoTipeAsli = cocok[1];
  const base64 = cocok[2];
  const fotoAsli = Buffer.from(base64, "base64");

  if (
    fotoAsli.length === 0 ||
    fotoAsli.length > BATAS_FOTO ||
    fotoAsli.toString("base64") !== base64
  ) {
    salah("Ukuran foto maksimal 400 KB atau data foto tidak valid.");
  }

  let formatSesuai = false;

  if (fotoTipeAsli === "image/jpeg") {
    formatSesuai =
      fotoAsli.length >= 3 &&
      fotoAsli[0] === 0xff &&
      fotoAsli[1] === 0xd8 &&
      fotoAsli[2] === 0xff;
  } else if (fotoTipeAsli === "image/png") {
    formatSesuai =
      fotoAsli.length >= 8 &&
      fotoAsli
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  } else if (fotoTipeAsli === "image/webp") {
    formatSesuai =
      fotoAsli.length >= 12 &&
      fotoAsli.toString("ascii", 0, 4) === "RIFF" &&
      fotoAsli.toString("ascii", 8, 12) === "WEBP";
  }

  if (!formatSesuai) {
    salah("Isi foto tidak sesuai dengan format file yang dikirim.");
  }

  try {
    const gambar = sharp(fotoAsli, {
      limitInputPixels: 20_000_000,
      failOn: "error",
      animated: false,
    });

    const metadata = await gambar.metadata();

    if (
      !["jpeg", "png", "webp"].includes(metadata.format) ||
      metadata.width < 1 ||
      metadata.height < 1
    ) {
      salah("Isi foto tidak valid atau format tidak didukung.");
    }

    if (
      (fotoTipeAsli === "image/jpeg" && metadata.format !== "jpeg") ||
      (fotoTipeAsli === "image/png" && metadata.format !== "png") ||
      (fotoTipeAsli === "image/webp" && metadata.format !== "webp")
    ) {
      salah("Format gambar tidak sesuai dengan Data URL.");
    }

    const pemroses = sharp(fotoAsli, {
      limitInputPixels: 20_000_000,
      failOn: "error",
      animated: false,
    })
      .rotate()
      .resize({
        width: 2000,
        height: 2000,
        fit: "inside",
        withoutEnlargement: true,
      });

    let hasil;

    if (metadata.format === "jpeg") {
      hasil = await pemroses
        .jpeg({ quality: 85, mozjpeg: true })
        .toBuffer();
    } else if (metadata.format === "png") {
      hasil = await pemroses
        .png({ compressionLevel: 9, palette: true })
        .toBuffer();
    } else {
      hasil = await pemroses
        .webp({ quality: 85, effort: 5 })
        .toBuffer();
    }

    if (hasil.length === 0 || hasil.length > BATAS_FOTO) {
      salah("Hasil pemrosesan foto melebihi batas 400 KB.");
    }

    return {
      foto: hasil,
      fotoTipe: fotoTipeAsli,
      fotoHash: createHash("sha256").update(hasil).digest("hex"),
    };
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }

    salah("Foto tidak dapat diproses atau file gambar rusak.");
  }
}
export async function penawaranValid(body) {
  objekValid(body, [
    "penyediaId",
    "nama",
    "kategori",
    "hargaNormal",
    "hargaPenawaran",
    "stok",
    "satuan",
    "status",
    "berakhirPada",
    "foto",
    "versi",
  ]);

  const hasil = {
    penyediaId: idValid(body.penyediaId, "penyediaId"),
    nama: teksValid(body.nama, "nama", 3, 120),
    kategori: teksValid(body.kategori, "kategori", 1, 40),
    hargaNormal: angkaValid(body.hargaNormal, "hargaNormal", 1, 999999999999),
    hargaPenawaran: angkaValid(
      body.hargaPenawaran,
      "hargaPenawaran",
      0,
      999999999999,
    ),
    stok: angkaValid(body.stok, "stok", 0, 2147483647),
    satuan: teksValid(body.satuan, "satuan", 1, 20),
    status: teksValid(body.status, "status", 1, 20),
  };

  if (hasil.hargaPenawaran > hasil.hargaNormal) {
    salah("hargaPenawaran tidak boleh melebihi hargaNormal.");
  }

  if (!STATUS_PENAWARAN.has(hasil.status)) {
    salah("status tidak dikenal.");
  }

  const fotoDiubah = Object.hasOwn(body, "foto");
  const fotoData = fotoDiubah
    ? await fotoValid(body.foto)
    : { foto: undefined, fotoTipe: undefined, fotoHash: undefined };
  const versi =
    body.versi === undefined
      ? null
      : angkaValid(body.versi, "versi", 0, Number.MAX_SAFE_INTEGER);

  return {
    ...hasil,
    berakhirPada: waktuValid(body.berakhirPada),
    fotoDiubah,
    ...fotoData,
    versi,
  };
}

export function pesananValid(body) {
  objekValid(body, ["emailPembeli", "items"]);

  const emailPembeli = teksValid(body.emailPembeli, "emailPembeli", 3, 254);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailPembeli)) {
    salah("Format emailPembeli tidak valid.");
  }

  if (
    !Array.isArray(body.items) ||
    body.items.length < 1 ||
    body.items.length > 10
  ) {
    salah("items wajib array berisi 1-10 item.");
  }

  const unik = new Set();

  const items = body.items.map((item) => {
    objekValid(item, ["penawaranId", "kuantitas"]);

    const penawaranId = idValid(item.penawaranId, "penawaranId");
    const kuantitas = angkaValid(item.kuantitas, "kuantitas", 1, 1000);

    if (unik.has(penawaranId)) {
      salah("ID penawaran tidak boleh ganda.");
    }

    unik.add(penawaranId);

    return { penawaranId, kuantitas };
  });

  items.sort((a, b) => {
    const idA = BigInt(a.penawaranId);
    const idB = BigInt(b.penawaranId);

    if (idA < idB) return -1;
    if (idA > idB) return 1;
    return 0;
  });

  return { emailPembeli, items };
}
