import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-static";

export async function GET() {
  const bytes = await readFile(path.join(process.cwd(), "build", "icon.ico"));
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/x-icon" } });
}
