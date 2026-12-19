import { PrismaClient, type Prisma } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"]
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

// Pass the transaction client when comparing a revision with data from that snapshot.
export async function dataRevision(db: Pick<Prisma.TransactionClient, "dataRevision"> = prisma) {
  const row = await db.dataRevision.findUniqueOrThrow({ where: { id: 1 }, select: { revision: true } });
  return row.revision;
}
