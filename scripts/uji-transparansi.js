import assert from "node:assert/strict";
import sharp from "sharp";
import { penawaranValid } from "../src/lib/api.js";

const dasar = {
  penyediaId: "1",
  nama: "Uji Transparansi",
  kategori: "makanan",
  hargaNormal: 10000,
  hargaPenawaran: 8000,
  stok: 10,
  satuan: "porsi",
  status: "aktif",
  berakhirPada: "2099-12-31T23:59:59+07:00",
};

const piksel = Buffer.from([
  255, 0, 0, 0,
  255, 0, 0, 255,
]);

const png = await sharp(piksel, {
  raw: { width: 2, height: 1, channels: 4 },
})
  .png()
  .toBuffer();

const hasil = await penawaranValid({
  ...dasar,
  foto: `data:image/png;base64,${png.toString("base64")}`,
});

const gambar = await sharp(hasil.foto)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

assert.equal(gambar.info.width, 2);
assert.equal(gambar.info.height, 1);
assert.equal(gambar.data[3], 0, "Piksel transparan harus tetap transparan.");
assert.equal(gambar.data[7], 255, "Piksel opak harus tetap opak.");

console.log("PASS PNG transparan tetap transparan.");
