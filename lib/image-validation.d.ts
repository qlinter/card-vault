export const maxDecodedImagePixels: number;
export function imageExtension(bytes: Buffer): "jpg" | "png" | "webp" | null;
export function decodeImage(input: string | Buffer): Promise<void>;
