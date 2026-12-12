import { NextResponse } from "next/server";
import { normalizeCardEntryId } from "./card-entry-domain.ts";
import { errorMessage } from "./feedback-messages.ts";

type CardEntryRouteContext = {
  params: Promise<{ id: string }>;
};

const invalidIdMessages = {
  draft: "草稿编号无效。",
  queue: "待处理项编号无效。",
  template: "模板编号无效。"
};

export function cardEntryItemRoute(
  kind: keyof typeof invalidIdMessages,
  fallback: string,
  handle: (id: string, request: Request) => Promise<Response>,
  errorStatus?: (error: unknown) => number
) {
  return async (request: Request, context: CardEntryRouteContext) => {
    try {
      const id = normalizeCardEntryId((await context.params).id);
      if (!id) return NextResponse.json({ error: invalidIdMessages[kind] }, { status: 400 });
      return await handle(id, request);
    } catch (error) {
      return cardEntryErrorResponse(error, fallback, errorStatus?.(error));
    }
  };
}

export function cardEntryErrorResponse(
  error: unknown,
  fallbackMessage: string,
  status = 400
) {
  return NextResponse.json(
    { error: errorMessage(error, fallbackMessage) },
    { status }
  );
}
