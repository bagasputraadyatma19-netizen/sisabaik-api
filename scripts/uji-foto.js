import assert from "node:assert/strict";
import sharp from "sharp";
import { penawaranValid } from "../src/lib/api.js";

const dasar = {
  penyediaId: "1",
  nama: "Uji Foto",
  kategori: "makanan",
  hargaNormal: 10000,
  hargaPenawaran: 8000,
  stok: 10,
  satuan: "porsi",
  status: "aktif",
  berakhirPada: "2099-12-31T23:59:59+07:00",
};

let jumlah = 0;

async function uji(nama, fungsi) {
  await fungsi();
  jumlah++;
  console.log(`PASS ${nama}`);
}

async function gambar(format) {
  const opsi = {
    create: {
      width: 32,
      height: 32,
      channels: 4,
      background: { r: 220, g: 80, b: 60, alpha: 1 },
    },
  };

  let pemroses = sharp(opsi);

  if (format === "jpeg") {
    pemroses = pemroses.jpeg();
  } else if (format === "png") {
    pemroses = pemroses.png();
  } else {
    pemroses = pemroses.webp();
  }

  return pemroses.toBuffer();
}

function dataUrl(buffer, mime) {
  return `data:${mime};base64,${buffer.toString("base64")}`;
}

for (const [format, mime] of [
  ["jpeg", "image/jpeg"],
  ["png", "image/png"],
  ["webp", "image/webp"],
]) {
  await uji(`${format.toUpperCase()} valid diproses`, async () => {
    const asli = await gambar(format);
    const hasil = await penawaranValid({
      ...dasar,
      foto: dataUrl(asli, mime),
    });

    const metadata = await sharp(hasil.foto).metadata();

    assert.equal(metadata.format, format);
    assert.equal(hasil.fotoTipe, mime);
    assert.ok(Buffer.isBuffer(hasil.foto));
    assert.ok(hasil.foto.length > 0);
    assert.ok(hasil.foto.length <= 409600);
    assert.match(hasil.fotoHash, /^[a-f0-9]{64}$/);
  });
}

await uji("Foto null diterima", async () => {
  const hasil = await penawaranValid({ ...dasar, foto: null });

  assert.equal(hasil.foto, null);
  assert.equal(hasil.fotoTipe, null);
  assert.equal(hasil.fotoHash, null);
});

await uji("Data gambar rusak ditolak", async () => {
  await assert.rejects(
    penawaranValid({
      ...dasar,
      foto: dataUrl(Buffer.from("bukan gambar"), "image/jpeg"),
    }),
    { status: 400 },
  );
});

await uji("MIME tidak sesuai ditolak", async () => {
  const asli = await gambar("png");

  await assert.rejects(
    penawaranValid({
      ...dasar,
      foto: dataUrl(asli, "image/jpeg"),
    }),
    { status: 400 },
  );
});

await uji("Foto lebih dari 400 KB ditolak", async () => {
  const besar = Buffer.alloc(409601, 1);

  await assert.rejects(
    penawaranValid({
      ...dasar,
      foto: dataUrl(besar, "image/jpeg"),
    }),
    { status: 400 },
  );
});

console.log(`\nPASS: ${jumlah} pengujian foto berhasil.`);
