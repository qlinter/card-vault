import type { CardFormValues } from "@/lib/card-form-values";
import type { CardImageRotation } from "@/lib/card-image-rotation";
import { buildCardData } from "@/lib/card-entry-domain";
import { parseInitialCardQuantity } from "@/lib/card-quantity";
import {
  maxImagesPerCard,
  removeCardImageIfExists,
  saveCardUploads
} from "@/lib/card-media-service";
import { prisma } from "@/lib/prisma";
import { createInitialFinancialHistory } from "@/lib/card-entry-finance-service";
import { readDraftImages, type DraftImage } from "./card-entry-draft-images.js";
import { detachDraft, queueDrafts, photoAvailable } from "./card-entry-draft-recovery";
import { draftImageContext } from "./card-entry-drafts";
import { assertDraftVersion, cardIdForSubmission } from "./card-write-guards";

export async function createCardEntry(input: {
  submissionId: string;
  values: CardFormValues;
  files: File[];
  frontChoice?: string;
  studioSource?: string;
  newImageRotations?: CardImageRotation[];
  queuedImageRotations?: Record<string, CardImageRotation>;
  draftId?: string;
  draftVersion?: string;
  queueItemId?: string;
}) {
  const { submissionId, values, files, newImageRotations = [], queuedImageRotations = {}, draftId, queueItemId } = input;
  const cardId = cardIdForSubmission(submissionId, draftId, queueItemId);
  const previous = await prisma.card.findUnique({ where: { id: cardId } });
  if (previous) return { card: previous, usedQueueItemId: queueItemId };
  const cardData = buildCardData(values);
  const initialQuantity = parseInitialCardQuantity(values.initialQuantity, cardData.collectionStatus);
  const queuedItem = queueItemId
    ? await prisma.cardEntryQueueItem.findFirst({
        where: { id: queueItemId, status: "ready" },
        include: { images: { orderBy: { sortOrder: "asc" } } }
      })
    : null;
  if (queueItemId && !queuedItem) {
    const committed = await prisma.card.findUnique({ where: { id: cardId } });
    if (committed) return { card: committed, usedQueueItemId: queueItemId };
    throw new Error("队列项目不存在、尚未准备完成或已经被处理。");
  }
  const queuedPaths = queuedItem?.images.flatMap((image) =>
    image.processedPath ? [image.processedPath] : []
  ) ?? [];
  if (queuedItem && (!queuedPaths.length || queuedPaths.length !== queuedItem.images.length)) {
    throw new Error("队列项目缺少预处理图片，请重试或重新导入。");
  }
  if (!(await Promise.all(queuedPaths.map(photoAvailable))).every(Boolean)) throw new Error("草稿图片缺失，请先打开草稿并修复。");
  const totalImageCount = queuedPaths.length + files.length;
  if (totalImageCount < 1) throw new Error("至少上传 1 张图片。");
  if (totalImageCount > maxImagesPerCard) {
    throw new Error(`最多上传 ${maxImagesPerCard} 张图片。`);
  }

  let imagePaths = await saveCardUploads(files);
  const draftCopies: string[] = [];
  let completedDraftImages: DraftImage[] = [];
  try {
    const {card,studioPhotoId} = await prisma.$transaction(async (transaction) => {
      // Reserve the unique submission identity before reading/consuming a queue or draft.
      // SQLite serializes this write; a losing retry returns the committed card below.
      const created = await transaction.card.create({ data: { id: cardId, ...cardData, holdingQuantity: initialQuantity } });
      const transactionQueueItem = queueItemId
        ? await transaction.cardEntryQueueItem.findFirst({
            where: { id: queueItemId, status: "ready" },
            include: { images: { orderBy: { sortOrder: "asc" } } }
          })
        : null;
      if (queueItemId && !transactionQueueItem?.images.length) {
        throw new Error("队列项目已在其他录入流程中处理。");
      }
      const transactionQueueImages = transactionQueueItem?.images.map((image) => {
        if (!image.processedPath) throw new Error("队列项目缺少预处理图片。");
        return {
          key: "queued:" + image.id,
          path: image.processedPath,
          rotation: queuedImageRotations[image.id] ?? 0
        };
      }) ?? [];
      const pictures = [
        ...transactionQueueImages,
        ...imagePaths.map((pathValue, index) => ({ key: "new:" + index, path: pathValue, rotation: newImageRotations[index] ?? 0 }))
      ];
      const first = input.frontChoice || pictures[0].key;
      if (!pictures.some(image => image.key === first)) throw new Error("请选择有效的首图。");
      await transaction.cardImage.createMany({ data: pictures.map(({ key, ...image }, index) => ({ cardId, ...image, sortOrder: key === first ? 0 : index + 1 })) });
      const studioKey=input.studioSource ?? first;
      const studioIndex=pictures.findIndex(image=>image.key===studioKey);
      const studioPhoto=studioIndex<0 ? null : await transaction.cardImage.findFirst({
        where:{cardId,sortOrder:studioKey===first ? 0 : studioIndex+1},select:{id:true}
      });
      await createInitialFinancialHistory(
        transaction,
        created.id,
        values,
        cardData.gradingCompany,
        initialQuantity
      );
      if (draftId) {
        const draft = await transaction.cardEntryDraft.findUnique({ where: { id: draftId } });
        assertDraftVersion(draft, input.draftVersion);
        if (draft) {
          const context = await draftImageContext(transaction, draft.valuesJson);
          if (context.missingQueue || (context.queueItemId && context.queueItemId !== queueItemId)) throw new Error("草稿关联的队列项目已变化，请重新打开草稿。");
          completedDraftImages = readDraftImages(draft.valuesJson);
        }
        await transaction.cardEntryDraft.deleteMany({ where: { id: draftId } });
      }
      if (transactionQueueItem) {
        const { drafts } = await queueDrafts(transaction, transactionQueueItem.id);
        for (const other of drafts) await detachDraft(transaction, other, transactionQueueItem.images, draftCopies);
        await transaction.cardEntryQueueItem.delete({
          where: { id: transactionQueueItem.id }
        });
        const remaining = await transaction.cardEntryQueueItem.count({
          where: { batchId: transactionQueueItem.batchId }
        });
        if (remaining === 0) {
          await transaction.cardEntryBatch.delete({
            where: { id: transactionQueueItem.batchId }
          });
        }
      }
      return {card:created,studioPhotoId:studioPhoto?.id};
    });
    imagePaths = [];
    await Promise.all(completedDraftImages.map(image => removeCardImageIfExists(image.path)));
    return { card, studioPhotoId, usedQueueItemId: queueItemId };
  } catch (error) {
    await Promise.all(draftCopies.map(removeCardImageIfExists));
    // Another request can have committed while this request was preparing its images.
    const committed = await prisma.card.findUnique({ where: { id: cardId } });
    if (committed) return { card: committed, usedQueueItemId: queueItemId };
    throw error;
  } finally {
    await Promise.all(imagePaths.map((imagePath) => removeCardImageIfExists(imagePath)));
  }
}
