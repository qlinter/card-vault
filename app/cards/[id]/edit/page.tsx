import { studioEntryDefaults } from "@/lib/studio-images";
import { cardImageOrder } from "@/lib/card-image-order";
import { resolvePositionCollectionStatus } from "@/lib/position-accounting";
import { EditCardForm } from "@/components/edit-card-form";
import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import { encodeReturnTo, normalizeReturnTo, toScalar } from "@/lib/query-params";
import { PageBack, PageHeading } from "@/components/page-heading";
import { cardEditVersions } from "@/lib/card-write-guards";
import { updateCardFormAction } from "@/app/actions/cards";

type EditProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function EditCardPage({ params, searchParams }: EditProps) {
  const { id } = await params;
  const query = await searchParams;
  const card = await prisma.card.findUnique({
    where: { id },
    include: { images: { orderBy: cardImageOrder } }
  });

  if (!card) {
    notFound();
  }

  const transactions = card.holdingQuantity === 0 ? await prisma.cardTransaction.findMany({where:{cardId:id}}) : [];
  const ledgerStatus = transactions.length ? resolvePositionCollectionStatus(card.collectionStatus,{transactions,expenses:[]}) : undefined;
  const error = toScalar(query.error);
  const returnTo = normalizeReturnTo(toScalar(query.returnTo));

  return (
    <div className="page entry-page">
      <PageHeading title="编辑卡牌" subtitle={card.playerName} actions={<PageBack href={`/cards/${card.id}${encodeReturnTo(returnTo)}`} label="返回详情" />} />
      <EditCardForm card={card} studioDefaults={studioEntryDefaults()} ledgerStatus={ledgerStatus} action={updateCardFormAction.bind(null, card.id)} {...cardEditVersions(card)} error={error} returnTo={returnTo} />
    </div>
  );
}
