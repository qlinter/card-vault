import { DataCenter } from "./data-center";
import { StorageSettings } from "./storage-settings";
import { resolveConfiguredDataDir } from "@/lib/storage-paths";

import { prisma } from "@/lib/prisma";

export async function DataWorkspace({ embedded = false }: { embedded?: boolean }) {
  const interrupted = await prisma.bulkJob.findFirst({
    where: {
      kind: "import",
      OR: [
        { status: { in: ["running", "partial", "undo-running", "undo-partial"] } },
        { status: "preview", rows: { some: { status: "applied" } } }
      ]
    },
    orderBy: { updatedAt: "desc" },
    select: { id: true, status: true }
  });
  return (
    <DataCenter embedded={embedded} resumeId={interrupted?.id} resumeUndo={interrupted?.status.startsWith("undo")} maintenance={<StorageSettings currentPath={resolveConfiguredDataDir() ?? "未设置"} />} />
  );
}
