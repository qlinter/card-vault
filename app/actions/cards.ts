"use server";

import { cardImageOrder } from "@/lib/card-image-order";
import { requireAccount } from "@/lib/account-server";

import { resolvePositionCollectionStatus } from "@/lib/position-accounting";
import { closedStatusMessage, assertCollectionStatusQuantity } from "@/lib/card-quantity";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { parseStudioEntry, type StudioEntry } from "@/lib/studio-framing";
import { enqueueStudioImage, runStudioQueue } from "@/lib/studio-worker";
import { studioFile, removeStudioFile } from "@/lib/studio-images";
import { redirect } from "next/navigation";
import type { CardFormValues } from "@/lib/card-form-values";
import {
  buildCardData,
  normalizeCardEntryId,
  readCardEntrySaveIntent,
  readCardFormValues
} from "@/lib/card-entry-domain";
import { createCardEntry } from "@/lib/card-entry-service";
import { readCardImageRotationRecord, readNewCardImageRotations } from "@/lib/card-image-rotation";
import { getNextReadyCardEntryQueueItemId } from "@/lib/card-entry-queue-service";
import {
  maxImagesPerCard,
  readCardImageFiles,
  removeCardImageIfExists,
  saveCardUploads
} from "@/lib/card-media-service";
import { prisma } from "@/lib/prisma";
import { errorMessage } from "@/lib/feedback-messages";
import { normalizeReturnTo } from "@/lib/query-params";
import { assertCardDeleteVersion, cardDeleteConflictMessage, cardDeleteInclude, assertCardEditVersion, cardEditConflictMessage, cardEditVersions } from "@/lib/card-write-guards";

export type CreateCardFormState = {
  error?: string;
  values: CardFormValues;
  submissionId?: string;
  expectedVersion?: string;
};

async function scheduleStudioImage(cardId:string,formData:FormData,entry?:StudioEntry,photoId?:string) {
  if (entry?.mode==="skip") return;
  const revision = formData.get("studioRevision");
  try {
    const options={style:entry?.style,frame:entry?.frame,photo:photoId ? {id:photoId} : undefined,
      revision: revision === null ? undefined : String(revision)};
    if (await enqueueStudioImage(cardId,undefined,false,entry?.mode!=="generate",options)) {
      after(runStudioQueue);
      return "queued";
    }
  }
  catch { console.warn("Studio image pending; generation can be resumed in AI settings."); }
  if (revision !== null) return "skipped";
}

export async function createCardFormAction(
  _previousState: CreateCardFormState,
  formData: FormData
): Promise<CreateCardFormState> {
  await requireAccount();
  let redirectPath: string | null = null;
  const values = readCardFormValues(formData);
  const saveIntent = readCardEntrySaveIntent(formData);
  const draftId = normalizeCardEntryId(formData.get("draftId"));
  const queueItemId = normalizeCardEntryId(formData.get("queueItemId"));
  const submissionId = _previousState.submissionId ?? "";

  try {
    const files = readCardImageFiles(formData);
    const rawEntry=formData.get("studioEntry");
    const entry=parseStudioEntry(rawEntry);
    // An invalid preference can never turn a save-only request into a paid job.
    const result=await createCardEntry({
      studioSource:entry?.source,
      submissionId,
      values,
      files,
      frontChoice: String(formData.get("frontChoice") || ""),
      newImageRotations: readNewCardImageRotations(formData, files.length),
      queuedImageRotations: readCardImageRotationRecord(formData, "queuedImageRotations"),
      draftId,
      draftVersion: String(formData.get("draftVersion") ?? ""),
      queueItemId
    });
    const {card,usedQueueItemId}=result;
    const scheduled="studioPhotoId" in result && result.studioPhotoId && (rawEntry===null || entry)
      ? await scheduleStudioImage(card.id,formData,entry,result.studioPhotoId) : undefined;
    let nextQueueItemId: string | undefined;
    if (usedQueueItemId) {
      try {
        nextQueueItemId = await getNextReadyCardEntryQueueItemId();
      } catch {
        // The card is already committed; queue lookup failure must not invite a duplicate resubmission.
      }
    }

    revalidatePath("/");
    revalidatePath("/showcase");
    revalidatePath("/portfolio");
    revalidatePath("/cards/new");
    revalidatePath("/collection");
    if (saveIntent === "view") {
      redirectPath = `/cards/${card.id}?success=created` + (scheduled === "skipped" ? "&studioSkipped=1" : "");
    } else {
      const params = new URLSearchParams({ success: "created" });
      if (nextQueueItemId) params.set("queue", nextQueueItemId);
      if (scheduled === "queued") params.set("studio",card.id);
      if (scheduled === "skipped") params.set("studioSkipped","1");
      redirectPath = `/cards/new?${params.toString()}`;
    }
  } catch (error) {
    return {
      error: errorMessage(error, "创建失败，请稍后重试。"),
      values,
      submissionId
    };
  }

  redirect(redirectPath);
}

export async function updateCardFormAction(cardId: string, _previousState: CreateCardFormState, formData: FormData): Promise<CreateCardFormState> {
  await requireAccount();
  const submittedVersion = formData.get("editVersion");
  const expectedVersion = typeof submittedVersion === "string" ? submittedVersion : "";
  const rawReturnTo = formData.get("returnTo");
  const returnTo = normalizeReturnTo(typeof rawReturnTo === "string" ? rawReturnTo : undefined);
  const returnQuery = returnTo ? `&returnTo=${encodeURIComponent(returnTo)}` : "";
  let redirectPath = `/cards/${cardId}/edit?error=unknown${returnQuery}`;
  const values = readCardFormValues(formData);

  try {
    const existing = await prisma.card.findUnique({
      where: { id: cardId },
      include: { images: { orderBy: cardImageOrder } }
    });

    if (!existing) {
      throw new Error("卡牌不存在或已删除。");
    }
    assertCardEditVersion(existing, expectedVersion);

    const cardData = buildCardData(values);
    const removeImageIds = formData.getAll("removeImageIds").map((value) => String(value));
    const files = readCardImageFiles(formData);
    const existingImageRotations = readCardImageRotationRecord(formData, "existingImageRotations");
    const newImageRotations = readNewCardImageRotations(formData, files.length);

    const front = existing.images[0];
    const chosen = String(formData.get("frontChoice") || "");
    const newIndex = files.findIndex((_, i) => chosen === "new:" + i);
    const existingChoice = existing.images.find(image => chosen === "existing:" + image.id && !removeImageIds.includes(image.id));
    if (chosen && newIndex < 0 && !existingChoice) throw new Error("请选择有效的首图。");
    const imagesToRemove = existing.images.filter(image => removeImageIds.includes(image.id));
    const remainingCount = existing.images.length - imagesToRemove.length + files.length;

    if (remainingCount < 1) {
      throw new Error("至少保留 1 张图片。");
    }
    if (remainingCount > maxImagesPerCard) {
      throw new Error(`最多保留 ${maxImagesPerCard} 张图片。`);
    }

    const imagePaths = await saveCardUploads(files);
    const previousStudio = studioFile(existing);
    let nextStudio: string | null;
    try {
      nextStudio = await prisma.$transaction(async (transaction) => {
        const current = await transaction.card.findUniqueOrThrow({ where: { id: cardId }, include: { images: true } });
        assertCardEditVersion(current, expectedVersion);
        if (current.collectionStatus !== cardData.collectionStatus) {
          assertCollectionStatusQuantity(cardData.collectionStatus, current.holdingQuantity);
          if (!current.holdingQuantity) {
            const transactions = await transaction.cardTransaction.findMany({where:{cardId}});
            if (resolvePositionCollectionStatus(cardData.collectionStatus, {transactions, expenses:[]}) !== cardData.collectionStatus) {
              throw new Error(closedStatusMessage);
            }
          }
        }
        await transaction.card.update({
          where: { id: cardId },
          data: cardData
        });

        if (imagesToRemove.length > 0) {
          await transaction.cardImage.deleteMany({
            where: { id: { in: imagesToRemove.map((image) => image.id) } }
          });
        }

        for (const image of existing.images) {
          if (!removeImageIds.includes(image.id) && existingImageRotations[image.id] !== undefined) {
            await transaction.cardImage.update({
              where: { id: image.id },
              data: { rotation: existingImageRotations[image.id] }
            });
          }
        }

        const lastRank = current.images.reduce((max, image) => Math.max(max, image.sortOrder), 0);
        const appended = imagePaths.map((path, index) => ({ cardId, path, rotation: newImageRotations[index] ?? 0, sortOrder: lastRank + 1 + index }));
        if (appended.length) {
          await transaction.cardImage.createMany({
            data: appended
          });
        }
        if (chosen) {
          const ordered = await transaction.cardImage.findMany({ where: { cardId }, orderBy: cardImageOrder });
          const index = ordered.findIndex(image => existingChoice ? image.id === existingChoice.id : image.path === imagePaths[newIndex]);
          if (index < 0) throw new Error("请选择有效的首图。");
          if (index > 0) {
            const [first] = ordered.splice(index, 1);
            ordered.unshift(first);
            for (const [rank, image] of ordered.entries()) await transaction.cardImage.update({ where: { id: image.id }, data: { sortOrder: rank } });
          }
        }
        const saved = await transaction.card.findUniqueOrThrow({ where: { id: cardId }, include: {
          images: { orderBy: cardImageOrder, take: 1 }
        } });
        return studioFile(saved);
      });
    } catch (error) {
      await Promise.all(imagePaths.map((imagePath) => removeCardImageIfExists(imagePath)));
      throw error;
    }

    const preference = parseStudioEntry(formData.get("studioEntry"));
    const scheduled = nextStudio && nextStudio !== previousStudio && preference
      ? await scheduleStudioImage(cardId, formData, preference) : undefined;
    if (front && imagesToRemove.some(image => image.id === front.id)) await removeStudioFile(previousStudio);
    await Promise.all(imagesToRemove.map((image) => removeCardImageIfExists(image.path)));

    revalidatePath("/");
    revalidatePath(`/cards/${cardId}`);
    revalidatePath("/showcase");
    revalidatePath(`/showcase/cards/${cardId}`);
    revalidatePath("/portfolio");
    redirectPath = `/cards/${cardId}?success=updated${returnQuery}` + (scheduled === "skipped" ? "&studioSkipped=1" : "");
  } catch (error) {
    const latest = await prisma.card.findUnique({ where: { id: cardId }, include: { images: true } }).catch(() => null);
    const message = latest && cardEditVersions(latest).version !== expectedVersion
      ? cardEditConflictMessage : errorMessage(error, "更新失败，请稍后重试。");
    return { error: message, values, expectedVersion };
  }

  redirect(redirectPath);
}

export async function deleteCardAction(cardId: string, expectedVersion: string): Promise<void> {
  await requireAccount();
  let redirectPath = "/?error=unknown";

  try {
    const images = await prisma.$transaction(async transaction => {
      const existing = await transaction.card.findUnique({ where: { id: cardId }, include: cardDeleteInclude });
      if (!existing) throw new Error("卡牌不存在或已删除。");
      assertCardDeleteVersion(existing, expectedVersion);
      await transaction.card.delete({ where: { id: cardId } });
      return existing.images;
    });
    await Promise.all(images.map((image) => removeCardImageIfExists(image.path)));

    revalidatePath("/");
    revalidatePath("/showcase");
    revalidatePath("/portfolio");
    redirectPath = "/?success=deleted";
  } catch (error) {
    const message = errorMessage(error, "删除失败，请稍后重试。");
    redirectPath = `${message === cardDeleteConflictMessage ? `/cards/${cardId}` : "/"}?error=${encodeURIComponent(message)}`;
  }

  redirect(redirectPath);
}
