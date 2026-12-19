import { decodeImage, imageExtension } from "./image-validation.js";
export { maxDecodedImagePixels } from "./image-validation.js";
export const supportedImageMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
import { maxStoredImageBytes } from "./card-image-limits.js";
export { maxStoredImageBytes } from "./card-image-limits.js";

type PreparedImageUpload = {
  buffer: Buffer;
  extension: "jpg" | "png" | "webp";
};

export async function prepareImageUpload(
  file: File,
  label: string,
  maxBytes = maxStoredImageBytes
): Promise<PreparedImageUpload> {
  if (!supportedImageMimeTypes.has(file.type)) {
    throw new Error(`${label}仅支持 jpg、jpeg、png、webp 图片格式。`);
  }
  if (file.size <= 0) {
    throw new Error(`${label}不能为空。`);
  }
  if (file.size > maxBytes) {
    throw new Error(`${label}不能超过 ${Math.floor(maxBytes / 1024 / 1024)}MB。`);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const extension = imageExtension(buffer);
  if (!extension || file.type !== "image/" + (extension === "jpg" ? "jpeg" : extension)) throw new Error(`${label}的实际文件内容与图片格式不一致。`);

  try {
    await decodeImage(buffer);
  } catch {
    throw new Error(`${label}无法解码，文件可能已损坏或像素尺寸过大。`);
  }
  return { buffer, extension };
}
