import { PageHeading, PageBack } from "@/components/page-heading";
import { studioEntryDefaults } from "@/lib/studio-images";
import { DraftRecovery } from "@/components/draft-recovery";
import { photoAvailable } from "@/lib/card-entry-draft-recovery";
import { CreateCardForm } from "@/components/create-card-form";
import { CardEntryQueuePanel } from "@/components/card-entry-queue-panel";
import {
  getCardEntryQueueItemSummary,
  getReadyCardEntryQueueNavigation,
  listCardEntryQueueItems
} from "@/lib/card-entry-queue-service";
import {
  normalizeCardEntryId,
  normalizeCardFormValues
} from "@/lib/card-entry-domain";
import {
  getCardEntryDraft,
  getQueueDraft,
  listCardEntryDrafts
} from "@/lib/card-entry-drafts";
import { emptyCardFormValues } from "@/lib/card-form-values";
import { toScalar } from "@/lib/query-params";
import { randomUUID } from "node:crypto";

type NewCardPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function NewCardPage({ searchParams }: NewCardPageProps) {
  const query = await searchParams;
  const requestedDraftId = toScalar(query.draft)?.trim();
  const requestedQueueId = toScalar(query.queue)?.trim();
  const draftId = normalizeCardEntryId(requestedDraftId);
  const requestedQueue = normalizeCardEntryId(requestedQueueId);
  const success = toScalar(query.success);

  const [recentDrafts, draft, queueItems] = await Promise.all([
    listCardEntryDrafts(),
    draftId ? getCardEntryDraft(draftId) : requestedQueue ? getQueueDraft(requestedQueue) : null,
    listCardEntryQueueItems()
  ]);
  const queueId = draft?.queueItemId ?? requestedQueue;
  const [requestedQueueItem, queueNavigation] = await Promise.all([
    queueId ? getCardEntryQueueItemSummary(queueId) : Promise.resolve(null),
    queueId ? getReadyCardEntryQueueNavigation(queueId) : Promise.resolve({})
  ]);
  const queueItem = requestedQueueItem?.status === "ready"
    ? requestedQueueItem
    : undefined;

  if (draft) {
    const urls = [...draft.images.map(image => image.path), ...(draft.queueItemId && queueItem ? queueItem.images.map(image => image.url) : [])];
    const missing = (await Promise.all(urls.map(photoAvailable))).some(available => !available);
    if (draft.missingQueue || (draft.queueItemId && !queueItem?.images.length) || missing) {
      const options = queueItems.filter(item => item.status === "ready" && item.id !== queueId)
        .map(item => ({ id: item.id, name: item.images.map(image => image.originalName).join(" · ") }));
      return <DraftRecovery id={draft.id} version={draft.version} title={draft.values.cardTitle || draft.values.playerName}
        queued={draft.missingQueue || Boolean(draft.queueItemId)} options={options} />;
    }
  }

  const initialValues = draft
    ? draft.values
    : queueItem?.recognition?.status === "review"
      ? normalizeCardFormValues({ ...queueItem.recognition.suggestion, isJerseyMatch: false })
      : normalizeCardFormValues(emptyCardFormValues);
  const initialMessage = success === "created"
    ? toScalar(query.studioSkipped) === "1" ? "上一张卡牌已保存，展馆图未排队。请在编辑页核对生图设置。" : "上一张卡牌已保存，可以继续录入。"
    : requestedDraftId && !draft
      ? "该草稿不存在或已经完成，已打开空白录入页。"
      : requestedQueueId && !queueItem
        ? "该队列项目不存在、尚未准备完成或已经完成。"
        : undefined;

  return (
    <div className="page entry-page">
      <PageHeading title="新增卡牌" actions={<PageBack href="/" label="返回收藏" />} />
      <CreateCardForm
        submissionId={randomUUID()}
        queuePanel={<CardEntryQueuePanel items={queueItems} activeItemId={queueItem?.id} />}
        initialValues={initialValues}
        initialDraftId={draft?.id} initialDraftVersion={draft?.version}
        initialQueueRotations={draft?.queuedImageRotations}
        studioDefaults={studioEntryDefaults()} initialStudioEntry={draft?.studioEntry}
        initialImages={draft?.images ?? []} initialFrontChoice={draft?.frontChoice}
        previousStudio={success==="created" ? normalizeCardEntryId(toScalar(query.studio)) : undefined}
        initialMessage={initialMessage}
        recentDrafts={recentDrafts}
        queueItem={queueItem}
        queueNavigation={queueNavigation}
      />
    </div>
  );
}
