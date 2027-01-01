import { parseSharePresentation } from "./share-presentation";
import { albumSources, renderAlbum } from "./studio-album-service";
import fs from "fs";
import type { ShareExportReview } from "./share-export-review";
import { sharePackageFiles } from "./share-package-files";
import { createHash, randomUUID } from "crypto";
import { mkdir, mkdtemp, rename, rm, writeFile } from "fs/promises";
import path from "path";
import packageJson from "@/package.json";
import { publicationContent, toPublicExportCard } from "@/lib/share-export-data";
import {
  cloudflareHeaders,
  cloudflareRobots,
  dropReadme,
  readmeDeploy,
  renderCardPage,
  renderIndex,
  renderNotFound,
  renderSectionPage,
  renderSubjectPage,
  siteCss,
  siteJs
} from "@/lib/share-export-render";
import {
  ExportCard,
  ExportData,
  ShareExportMode,
  ShareExportResult
} from "@/lib/share-export-types";
import { getShareBackgroundsDir, getShareCoversDir, getUploadsDir, resolveDataDir } from "@/lib/storage-paths";
import { shareThemeBackgroundPath } from "@/lib/share-themes";
import {
  createShareExportImageVariants,
  shareExportBackgroundMaxWidth,
  shareExportImageMaxEdge,
  shareExportThumbnailMaxEdge
} from "@/lib/share-export-images";
import { slugify } from "@/lib/slugify";
import { createZipArchive } from "@/lib/zip-archive";
import {
  renderExportValidationReport,
  ShareExportIssue,
  validateExportDirectory,
  validatePublicExportData
} from "@/lib/share-export-validation";
import { auditShareAccessibility } from "@/lib/share-accessibility";
import {
  compareShareExportData,
  findPreviousShareExportData,
  renderShareExportDiffReport
} from "@/lib/share-export-diff";

export type { ShareExportMode } from "@/lib/share-export-types";

function uniquePageHref(directory: string, value: string, index: number, used: Set<string>): string {
  const base = slugify(value, directory === "cards" ? "share" : `page-${index + 1}`);
  let slug = base;
  let duplicateIndex = 2;
  while (used.has(slug)) {
    slug = `${base}-${duplicateIndex}`;
    duplicateIndex += 1;
  }
  used.add(slug);
  return `${directory}/${slug}.html`;
}

function imageSourcePath(imagePath: string): string {
  return path.join(getUploadsDir(), path.basename(imagePath));
}

function coverSourcePath(imagePath: string): string {
  return path.join(getShareCoversDir(), path.basename(imagePath));
}

function backgroundSourcePath(imagePath: string): string {
  return path.join(getShareBackgroundsDir(), path.basename(imagePath));
}

export async function exportShareCollection(
  review: ShareExportReview, mode: ShareExportMode, verifyReview: () => Promise<void>
): Promise<ShareExportResult> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const exportRoot = path.join(resolveDataDir(), "exports");
  const localRoot = path.join(resolveDataDir(), "export-reports");
  const folderName = `${slugify(review.collection.slug).slice(0, 70)}-${mode}-${timestamp}-${randomUUID().slice(0, 8)}`;
  const folderPath = path.join(exportRoot, folderName);
  const zipPath = folderPath + ".zip";
  const diffPath = path.join(localRoot, folderName + "-EXPORT-DIFF.md");
  // History and incomplete output never live inside a deployable directory.
  await mkdir(localRoot, { recursive: true });
  await mkdir(exportRoot, { recursive: true });
  const staging = await mkdtemp(path.join(localRoot, ".working-"));
  let reportWritten = false, zipMoved = false;
  try {
    const site = path.join(staging, "site");
    const { result, report } = await renderPackage(review, mode, exportRoot, site);
    await verifyReview();
    await writeFile(diffPath, report, { encoding: "utf8", flag: "wx", mode: 0o600 });
    reportWritten = true;
    await rename(site + ".zip", zipPath);
    zipMoved = true;
    await rename(site, folderPath);
    return { ...result, folderPath, zipPath, diffPath, reportPath: path.join(folderPath, "CHECK-REPORT.md") };
  } catch (error) {
    if (zipMoved) await rm(zipPath, { force: true }).catch(() => {});
    if (reportWritten) await rm(diffPath, { force: true }).catch(() => {});
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

async function renderPackage(review: ShareExportReview, mode: ShareExportMode, exportRoot: string, folderPath: string) {
  const { collection } = review;
  const assetsDir = path.join(folderPath, "assets");
  const imageDir = path.join(assetsDir, "images");
  const cardsDir = path.join(folderPath, "cards");
  const sectionsDir = path.join(folderPath, "sections");
  const subjectsDir = path.join(folderPath, "subjects");

  // Validate every selected pair before creating folders or writing unrelated
  // photos. Rendering rechecks the same versions in case the owner edits a card.
  const albums = new Map(parseSharePresentation(collection.presentationConfig).albums?.map(album => [album.cardId, album]));
  for (const { card } of collection.items) {
    const album = albums.get(card.id);
    if (album) await albumSources(album);
  }

  await mkdir(imageDir, { recursive: true });
  await mkdir(cardsDir, { recursive: true });
  await mkdir(sectionsDir, { recursive: true });
  await mkdir(subjectsDir, { recursive: true });

  const cards: ExportCard[] = [];
  const issues: ShareExportIssue[] = [];
  const cardFileNames = new Set<string>();
  let imageCount = 0;
  let coverImage: string | null = null;
  let backgroundImage: string | null = null;
  const content = publicationContent(collection);

  for (const [cardIndex, item] of collection.items.entries()) {
    const card = item.card;
    const href = uniquePageHref("cards", card.playerName + "-" + card.cardTitle, cardIndex, cardFileNames);
    const images: ExportCard["images"] = [];

    const album=albums.get(card.id);
    if (album) {
      // Never publish unselected originals if a cropped album is stale.
      const result=await renderAlbum(album,shareExportImageMaxEdge);
      const optimized=await createShareExportImageVariants({
        sourcePath:result.bytes,targetDirectory:imageDir,baseName:(cardIndex+1)+"-album",quality:94
      });
      imageCount+=optimized.fileCount;
      cards.push(toPublicExportCard({item,href,images:[{...optimized.image,album:true}]}));
      continue;
    }
    const { studioPath: studio, photos } = review.sources[cardIndex];
    const sources = studio ? [{ path: path.basename(studio), rotation: 0 }] : card.images;
    for (const [imageIndex, image] of sources.entries()) {
      const source = studio ?? imageSourcePath(image.path);
      if (!studio && !photos[imageIndex]) {
        issues.push({
          level: "warning",
          code: "missing-card-image",
          message: `${card.playerName} / ${card.cardTitle} 的图片文件不存在，导出包将显示占位图。`
        });
        continue;
      }

      // Strip local file names and embedded metadata. Do not copy originals if
      // conversion fails, even when a thumbnail was already written.
      const optimized = await createShareExportImageVariants({
        sourcePath: source,
        targetDirectory: imageDir,
        baseName: `${cardIndex + 1}-${imageIndex + 1}-photo`,
        rotation: image.rotation
      }).catch(() => { throw new Error("分享图片处理失败，请检查图片后重新导出。"); });
      images.push(optimized.image);
      imageCount += optimized.fileCount;
    }

    cards.push(toPublicExportCard({ item, href, images }));
  }

  if (collection.coverImagePath?.startsWith("/share-covers/")) {
    const source = coverSourcePath(collection.coverImagePath);
    if (fs.existsSync(source)) {
      const optimized = await createShareExportImageVariants({
        sourcePath: source,
        targetDirectory: imageDir,
        baseName: "cover",
        thumbnail: false
      });
      coverImage = optimized.image.src;
      imageCount += optimized.fileCount;
    } else {
      issues.push({ level: "warning", code: "missing-cover", message: "自定义封面文件不存在，已改用卡牌图片或占位内容。" });
    }
  }

  const customBackground = collection.backgroundImagePath?.startsWith("/share-backgrounds/") ? collection.backgroundImagePath : null;
  const backgroundSource = customBackground ? backgroundSourcePath(customBackground)
    : path.join(process.cwd(), "public", shareThemeBackgroundPath(content.theme).replace(/^\/+/, ""));
  if (fs.existsSync(backgroundSource)) {
    const optimized = await createShareExportImageVariants({
      sourcePath: backgroundSource, targetDirectory: imageDir, baseName: customBackground ? "background" : "theme-background",
      thumbnail: false, maxWidth: shareExportBackgroundMaxWidth, maxHeight: 1600, quality: 80
    });
    backgroundImage = optimized.image.src;
    imageCount += optimized.fileCount;
  } else if (customBackground) {
    issues.push({ level: "warning", code: "missing-background", message: "自定义背景文件不存在，导出包将使用主题底色。" });
  }

  const sectionPageNames = new Set<string>();
  const subjectPageNames = new Set<string>();
  const subjectsByName = new Map<string, string[]>();
  for (const card of cards) {
    const ids = subjectsByName.get(card.playerName);
    if (ids) ids.push(card.id);
    else subjectsByName.set(card.playerName, [card.id]);
  }

  const data: ExportData = {
    ...content,
    coverImage,
    coverRotation: 0,
    backgroundImage,
    generatedAt: new Date().toISOString(),
    mode,
    sections: content.sections.map((section, index) => ({
      ...section,
      href: uniquePageHref("sections", section.title, index, sectionPageNames)
    })),
    subjects: [...subjectsByName.entries()].map(([name, cardIds], index) => ({
      name,
      cardIds,
      href: uniquePageHref("subjects", name, index, subjectPageNames)
    })),
    cards
  };

  issues.push(...validatePublicExportData(data));
  const accessibilityIssues = auditShareAccessibility(data);
  issues.push(...accessibilityIssues);
  const collectionKey = createHash("sha256").update(collection.id).digest("hex").slice(0, 20);
  const previousData = await findPreviousShareExportData(exportRoot, {
    slug: collection.slug,
    mode,
    collectionKey
  });
  const diff = compareShareExportData(data, previousData);
  const publicData = JSON.stringify(data, null, 2);
  const manifest = {
    format: "card-vault-share",
    formatVersion: 3,
    appVersion: packageJson.version,
    title: data.title,
    slug: collection.slug,
    collectionKey,
    mode,
    generatedAt: data.generatedAt,
    cardCount: cards.length,
    imageCount,
    sectionPageCount: data.sections.length,
    subjectPageCount: data.subjects?.length ?? 0,
    imagePolicy: {
      format: "webp",
      cardMaxEdge: shareExportImageMaxEdge,
      thumbnailMaxEdge: shareExportThumbnailMaxEdge,
      backgroundMaxWidth: shareExportBackgroundMaxWidth
    },
    accessibility: {
      passed: !accessibilityIssues.some((issue) => issue.level === "error"),
      errors: accessibilityIssues.filter((issue) => issue.level === "error").length,
      warnings: accessibilityIssues.filter((issue) => issue.level === "warning").length
    },
    diffSummary: {
      firstExport: diff.isFirstExport,
      previousGeneratedAt: diff.previousGeneratedAt,
      addedCards: diff.addedCardIds.length,
      removedCards: diff.removedCardIds.length,
      changedCards: diff.changedCardIds.length,
      contentChanged: diff.contentChanged,
      presentationChanged: diff.presentationChanged,
      sectionsChanged: diff.sectionsChanged
    },
    publicDataSha256: createHash("sha256").update(publicData).digest("hex"),
    temporaryPublishing: mode === "drop" ? { provider: "cloudflare-drop", expiresAfterMinutes: 60 } : null
  };

  await writeFile(path.join(assetsDir, "site.css"), siteCss(), "utf8");
  await writeFile(path.join(assetsDir, "site.js"), siteJs(), "utf8");
  await writeFile(path.join(assetsDir, "data.json"), publicData, "utf8");
  await writeFile(path.join(folderPath, "index.html"), renderIndex(data), "utf8");
  await writeFile(path.join(folderPath, "404.html"), renderNotFound(data), "utf8");
  await writeFile(path.join(folderPath, "publish-manifest.json"), JSON.stringify(manifest, null, 2), "utf8");


  if (mode === "drop") {
    await writeFile(path.join(folderPath, "README-Cloudflare-Drop.md"), dropReadme(data), "utf8");
    await writeFile(path.join(folderPath, "_headers"), cloudflareHeaders(), "utf8");
    await writeFile(path.join(folderPath, "robots.txt"), cloudflareRobots(), "utf8");
  } else {
    await writeFile(path.join(folderPath, "README-deploy.md"), readmeDeploy(data), "utf8");
  }

  for (const card of cards) {
    await writeFile(path.join(folderPath, card.href), renderCardPage(data, card), "utf8");
  }
  for (const section of data.sections) {
    if (section.href) await writeFile(path.join(folderPath, section.href), renderSectionPage(data, section), "utf8");
  }
  for (const subject of data.subjects ?? []) {
    await writeFile(path.join(folderPath, subject.href), renderSubjectPage(data, subject), "utf8");
  }

  const reportPath = path.join(folderPath, "CHECK-REPORT.md");
  await writeFile(reportPath, "正在生成检查报告。\n", "utf8");
  let validation = await validateExportDirectory(folderPath, issues);
  for (let pass = 0; pass < 5; pass += 1) {
    await writeFile(reportPath, renderExportValidationReport(validation), "utf8");
    const nextValidation = await validateExportDirectory(folderPath, issues);
    const stable =
      nextValidation.fileCount === validation.fileCount &&
      nextValidation.totalBytes === validation.totalBytes &&
      nextValidation.maxFileBytes === validation.maxFileBytes;
    validation = nextValidation;
    if (stable) break;
  }
  if (!validation.valid) {
    const errorSummary = validation.issues
      .filter((issue) => issue.level === "error")
      .slice(0, 3)
      .map((issue) => issue.message)
      .join("；");
    throw new Error(`分享包发布前检查未通过：${errorSummary}`);
  }

  await createZipArchive(folderPath, folderPath + ".zip", sharePackageFiles(data));

  const result = {
    cardCount: cards.length,
    imageCount,
    fileCount: validation.fileCount,
    totalBytes: validation.totalBytes,
    warningCount: validation.issues.filter((issue) => issue.level === "warning").length,
    diff: {
      isFirstExport: diff.isFirstExport,
      added: diff.addedCardIds.length,
      removed: diff.removedCardIds.length,
      changed: diff.changedCardIds.length
    }
  };
  return { result, report: renderShareExportDiffReport(diff, data) };
}
