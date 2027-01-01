"use server";

import { cardBatches } from "@/lib/card-batches";
import { reviewChanged, reviewShareExport } from "@/lib/share-export-review";
import { requireAccount } from "@/lib/account-server";

import { randomUUID } from "crypto";
import { assertShareVersion, shareEditVersion } from "@/lib/share-write-guards";
import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { albumSources } from "@/lib/studio-album-service";
import { parseAlbums } from "@/lib/studio-album";
import { prefersStudioImages } from "@/lib/showcase-source-server";
import { exportShareCollection, ShareExportMode } from "@/lib/share-export";
import { removeManagedShareImage, saveShareImage } from "@/lib/share-media-service";
import { createSharePresentation, sanitizeSharePresentationCards, serializeSharePresentation } from "@/lib/share-presentation";
import { parseShareSectionDrafts } from "@/lib/share-sections";
import { normalizeShareTheme } from "@/lib/share-themes";
import { errorMessage } from "@/lib/feedback-messages";
import { optionalText } from "@/lib/form-data";
import { slugify } from "@/lib/slugify";
import { scoutIdentity } from "@/lib/scout-identity";

function savedShareRedirect(formData: FormData, id: string, success: string) {
  const token = formData.get("draftSubmissionId");
  const query = new URLSearchParams({ success });
  if (typeof token === "string" && /^[\da-f-]{36}$/i.test(token)) {
    query.set("savedDraft", `${scoutIdentity()}:${id}`);
    query.set("submission", token);
  }
  return `/shares?${query}`;
}

async function uniqueSlug(title: string, existingId?: string): Promise<string> {
  const base = slugify(title);
  let candidate = base;
  let index = 2;

  while (true) {
    const existing = await prisma.shareCollection.findUnique({ where: { slug: candidate } });
    if (!existing || existing.id === existingId) {
      return candidate;
    }

    candidate = `${base}-${index}`;
    index += 1;
  }
}

function selectedCardIds(formData: FormData): string[] {
  const ids = [...new Set(formData.getAll("cardIds").map(value => String(value).trim()).filter(Boolean))];
  if (!ids.length) throw new Error("请至少选择一张卡牌。");
  return ids;
}

async function collectionData(formData: FormData, cardIds: string[]) {
  const title = optionalText(formData, "title");
  if (!title) {
    throw new Error("请填写分享集标题。");
  }

  const uploadedPaths: string[] = [];
  try {
    const albums=parseAlbums(formData.get("albumsJson"));
    const allowed=new Set(cardIds);
    for (const album of albums) {
      if (!allowed.has(album.cardId)) throw new Error("请重新核对画册对应的卡牌。");
      await albumSources(album);
    }
    const coverMode = optionalText(formData, "coverMode") ?? "auto";
    const coverUpload = formData.get("coverImage");
    let coverImagePath =
      coverMode === "custom" ? optionalText(formData, "existingCoverImagePath") : null;
    if (coverMode === "custom" && coverUpload instanceof File && coverUpload.size > 0) {
      coverImagePath = await saveShareImage(coverUpload, "cover");
      uploadedPaths.push(coverImagePath);
    }

    const backgroundUpload = formData.get("backgroundImage");
    const clearBackgroundImage = formData.get("clearBackgroundImage") === "on";
    let backgroundImagePath =
      clearBackgroundImage
        ? null
        : optionalText(formData, "existingBackgroundImagePath");
    if (!clearBackgroundImage && backgroundUpload instanceof File && backgroundUpload.size > 0) {
      backgroundImagePath = await saveShareImage(backgroundUpload, "background");
      uploadedPaths.push(backgroundImagePath);
    }

    return {
      data: {
        title,
        theme: normalizeShareTheme(formData.get("theme")),
        presentationConfig: serializeSharePresentation(
          sanitizeSharePresentationCards(createSharePresentation({
            templateId: formData.get("templateId"),
            layout: formData.get("layout"),
            backgroundPositionX: formData.get("backgroundPositionX"),
            backgroundPositionY: formData.get("backgroundPositionY"),
            panelOpacity: formData.get("panelOpacity"),
            typography: formData.get("typography"),
            density: formData.get("density"),
            imageFit: formData.get("imageFit"),
            textScale: formData.get("textScale"),
            albums, featuredCardIds: formData.get("featuredCardIdsJson")
          }), cardIds)
        ),
        subtitle: optionalText(formData, "subtitle"),
        description: optionalText(formData, "description"),
        themeNarrative: optionalText(formData, "themeNarrative"),
        themeHighlights: optionalText(formData, "themeHighlights"),
        groupNotes: optionalText(formData, "groupNotes"),
        coverImagePath,
        backgroundImagePath
      },
      uploadedPaths
    };
  } catch (error) {
    await Promise.all(uploadedPaths.map((imagePath) => removeManagedShareImage(imagePath)));
    throw error;
  }
}

function itemData(cardIds: string[], formData: FormData) {
  return cardIds
    .map((cardId, index) => {
      const sortValue = Number.parseInt(String(formData.get(`sortOrder-${cardId}`) ?? ""), 10);
      return {
        cardId,
        sortOrder: Number.isFinite(sortValue) && sortValue > 0 ? sortValue : index,
        displayTitle: optionalText(formData, `displayTitle-${cardId}`),
        displayDescription: optionalText(formData, `displayDescription-${cardId}`)
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

async function createShareStructure(
  transaction: Prisma.TransactionClient,
  shareCollectionId: string,
  cardIds: string[],
  formData: FormData
): Promise<void> {
  await transaction.shareCollectionItem.createMany({
    data: itemData(cardIds, formData).map((item) => ({ ...item, shareCollectionId }))
  });

  const sections = parseShareSectionDrafts(formData.get("sectionsJson"), cardIds);
  for (const [index, section] of sections.entries()) {
    const created = await transaction.shareSection.create({
      data: {
        id: randomUUID(),
        shareCollectionId,
        title: section.title,
        description: section.description || null,
        layout: section.layout,
        sortOrder: index
      }
    });
    for (const ids of cardBatches(section.cardIds)) {
      await transaction.shareCollectionItem.updateMany({
        where: { shareCollectionId, cardId: { in: ids } },
        data: { sectionId: created.id }
      });
    }
  }
}

export async function createShareCollectionAction(_previousState: { error: string }, formData: FormData): Promise<{ error: string }> {
  await requireAccount();
  let redirectPath: string;
  let uploadedPaths: string[] = [];

  try {
    const cardIds = selectedCardIds(formData);

    const collection = await collectionData(formData, cardIds);
    const data = collection.data;
    uploadedPaths = collection.uploadedPaths;
    const slug = await uniqueSlug(data.title);
    await prisma.$transaction(async (transaction) => {
      const created = await transaction.shareCollection.create({ data: { ...data, slug } });
      await createShareStructure(transaction, created.id, cardIds, formData);
    });
    uploadedPaths = [];

    revalidatePath("/shares");
    redirectPath = savedShareRedirect(formData, "new", "created");
  } catch (error) {
    await Promise.all(uploadedPaths.map((imagePath) => removeManagedShareImage(imagePath)));
    return { error: errorMessage(error, "创建分享集失败，请稍后重试。") };
  }

  redirect(redirectPath);
}

export async function updateShareCollectionAction(shareId: string, _previousState: { error: string }, formData: FormData): Promise<{ error: string }> {
  await requireAccount();
  let redirectPath = `/shares/${shareId}/edit?error=unknown`;
  let uploadedPaths: string[] = [];

  try {
    const expectedVersion = String(formData.get("editVersion") ?? "");
    const existing = await prisma.shareCollection.findUnique({ where: { id: shareId }, include: { items: true, sections: true } });
    if (!existing) {
      throw new Error("分享集不存在或已删除。");
    }

    assertShareVersion(existing, expectedVersion);

    const cardIds = selectedCardIds(formData);

    const collection = await collectionData(formData, cardIds);
    const data = collection.data;
    uploadedPaths = collection.uploadedPaths;
    const slug = await uniqueSlug(data.title, shareId);
    await prisma.$transaction(async (transaction) => {
      const current = await transaction.shareCollection.findUniqueOrThrow({ where: { id: shareId }, include: { items: true, sections: true } });
      assertShareVersion(current, expectedVersion);
      await transaction.shareCollection.update({
        where: { id: shareId },
        data: { ...data, slug }
      });
      await transaction.shareCollectionItem.deleteMany({ where: { shareCollectionId: shareId } });
      await transaction.shareSection.deleteMany({ where: { shareCollectionId: shareId } });
      await createShareStructure(transaction, shareId, cardIds, formData);
    });
    uploadedPaths = [];

    const replacedPaths = [
      existing.coverImagePath !== data.coverImagePath ? existing.coverImagePath : null,
      existing.backgroundImagePath !== data.backgroundImagePath ? existing.backgroundImagePath : null
    ].filter((imagePath): imagePath is string => Boolean(imagePath));
    await Promise.all(replacedPaths.map((imagePath) => removeManagedShareImage(imagePath)));

    revalidatePath("/shares");
    revalidatePath(`/shares/${shareId}/edit`);
    revalidatePath(`/shares/${shareId}/preview`);
    revalidatePath(`/shares/${shareId}/export`);
    redirectPath = savedShareRedirect(formData, shareId, "updated");
  } catch (error) {
    await Promise.all(uploadedPaths.map((imagePath) => removeManagedShareImage(imagePath)));
    const message = errorMessage(error, "更新分享集失败，请稍后重试。");
    return { error: message };
  }

  redirect(redirectPath);
}

export async function deleteShareCollectionAction(shareId: string, formData: FormData): Promise<void> {
  await requireAccount();
  let redirectPath = "/shares?success=deleted";

  try {
    if (formData.get("confirmDelete") !== "yes") throw new Error("请先确认删除分享集。");
    const existing = await prisma.$transaction(async tx => {
      const share = await tx.shareCollection.findUnique({ where: { id: shareId }, include: { items: true, sections: true } });
      if (!share) throw new Error("分享集不存在或已删除。");
      if (shareEditVersion(share) !== formData.get("editVersion")) throw new Error("分享集已更新，本次未删除，请重新核对。");
      return tx.shareCollection.delete({ where: { id: shareId } });
    });
    await Promise.all(
      [existing.coverImagePath, existing.backgroundImagePath].map((imagePath) => removeManagedShareImage(imagePath))
    );
    revalidatePath("/shares");
  } catch (error) {
    const message = errorMessage(error, "删除分享集失败，请稍后重试。");
    redirectPath = `/shares?error=${encodeURIComponent(message)}`;
  }

  redirect(redirectPath);
}

export async function exportShareCollectionAction(shareId: string, formData: FormData): Promise<void> {
  await requireAccount();
  let redirectPath = `/shares/${shareId}/export?error=unknown`;

  try {
    const requestedMode = formData.get("exportMode");
    const mode: ShareExportMode = requestedMode === "static" ? "static" : "drop";
    const studio = await prefersStudioImages();
    const review = await reviewShareExport(shareId, studio);
    if (!review) {
      throw new Error("分享集不存在或已删除。");
    }
    if (review.version !== formData.get("editVersion")) throw new Error(reviewChanged);
    if (review.privateCount && formData.get("includePrivate") !== "yes") throw new Error("请确认是否公开所选私密卡。");
    if (review.collection.items.length === 0) {
      throw new Error("分享集没有选中的卡牌。");
    }

    const result = await exportShareCollection(review, mode, async () => {
      if ((await reviewShareExport(shareId, studio))?.version !== review.version) throw new Error(reviewChanged);
    });
    redirectPath = `/shares/${shareId}/export?success=${mode}&path=${encodeURIComponent(result.folderPath)}&zip=${encodeURIComponent(result.zipPath)}&report=${encodeURIComponent(result.reportPath)}&diff=${encodeURIComponent(result.diffPath)}&cards=${result.cardCount}&images=${result.imageCount}&files=${result.fileCount}&bytes=${result.totalBytes}&warnings=${result.warningCount}&first=${result.diff.isFirstExport ? "1" : "0"}&added=${result.diff.added}&removed=${result.diff.removed}&changed=${result.diff.changed}`;
  } catch (error) {
    const message = errorMessage(error, "导出失败，请稍后重试。");
    redirectPath = `/shares/${shareId}/export?error=${encodeURIComponent(message)}`;
  }

  redirect(redirectPath);
}
