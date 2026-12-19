import "server-only";
import { dataRevision } from "./prisma";
import type { Prisma } from "@prisma/client";
import { canonicalCardField } from "./card-entry-duplicate-domain";

type Client = Pick<Prisma.TransactionClient, "card" | "dataRevision">;
type Entry = { id: string; certNumber: string | null };

// Scope the index to one preview, apply chunk or manual check. Using the same
// Unicode key for existing records avoids rewriting any printed certificate.
export class CertificateLookup {
  private revision?: bigint;
  private index = new Map<string, Set<string>>();

  private add({ id, certNumber }: Entry) {
    const key = canonicalCardField(certNumber);
    if (!key) return;
    const ids = this.index.get(key) ?? new Set<string>();
    ids.add(id);
    this.index.set(key, ids);
  }

  async read(client: Client) {
    const revision = await dataRevision(client);
    if (this.revision !== revision) {
      const cards = await client.card.findMany({ where: { certNumber: { not: null } }, select: { id: true, certNumber: true }, orderBy: [{ createdAt: "desc" }, { id: "asc" }] });
      this.index.clear();
      for (const card of cards) this.add(card);
      this.revision = revision;
    }
    return (value: string) => Array.from(this.index.get(canonicalCardField(value)) ?? []);
  }

  // Called inside the same transaction only after read(). Any external write
  // (or rollback) forces a reload before the next row.
  async track(client: Client, card: Entry, previous?: Entry) {
    if (previous) this.index.get(canonicalCardField(previous.certNumber))?.delete(previous.id);
    this.add(card);
    this.revision = await dataRevision(client);
  }
}
