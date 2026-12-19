// File signatures are cheap to check on a whole library. Pixel decoding is
// reserved for uploads and explicit integrity checks, including animated frames.
const maxDecodedImagePixels = 80_000_000;
const png = Buffer.from("89504e470d0a1a0a", "hex");
const jpeg = Buffer.from("ffd8ff", "hex");

function imageExtension(bytes) {
  if (bytes.subarray(0, 8).equals(png)) return "png";
  if (bytes.subarray(0, 3).equals(jpeg)) return "jpg";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

async function decodeImage(input) {
  const sharp = require("sharp");
  await sharp(input, { failOn: "warning", limitInputPixels: maxDecodedImagePixels, animated: true }).stats();
}

module.exports = { imageExtension, maxDecodedImagePixels, decodeImage };
