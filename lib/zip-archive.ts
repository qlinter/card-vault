import path from "node:path";
import { listRelativeFiles } from "./file-tree.ts";
import { writeStreamingZip } from "./streaming-zip.js";

export async function createZipArchive(sourceDir: string, zipPath: string, expected?: ReadonlySet<string>): Promise<void> {
  const files = await listRelativeFiles(sourceDir);
  if (expected && (files.length !== expected.size || files.some(file => !expected.has(file)))) {
    throw new Error("分享包文件与已核对的内容不符，请重新导出。");
  }
  await writeStreamingZip(zipPath, files.map(name => ({ name, path: path.join(sourceDir, name) })));
}
