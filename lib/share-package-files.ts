import type { ExportData } from "./share-export-types.ts";

/** Include only files used by this export. Local comparisons and old assets
 * must not travel in either a deployed directory or its archive. */
export function sharePackageFiles(data: ExportData) {
  const files = new Set(["index.html", "404.html", "assets/data.json", "assets/site.js", "assets/site.css",
    "publish-manifest.json", "CHECK-REPORT.md",
    ...(data.mode === "drop" ? ["README-Cloudflare-Drop.md", "_headers", "robots.txt"] : ["README-deploy.md"])]);
  for (const card of data.cards) {
    files.add(card.href);
    for (const image of card.images) {
      files.add(image.src);
      files.add(image.thumbnailSrc);
    }
  }
  for (const section of data.sections) if (section.href) files.add(section.href);
  for (const subject of data.subjects ?? []) files.add(subject.href);
  if (data.coverImage) files.add(data.coverImage);
  if (data.backgroundImage) files.add(data.backgroundImage);
  return files;
}
