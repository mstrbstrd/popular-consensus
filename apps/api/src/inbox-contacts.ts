import { prisma, Prisma } from "@pc/db";
import { z } from "zod";

export const person = { id: true, username: true, displayName: true };
export const personId = z.string().min(1).max(128);
export const actor = z.object({ actor: personId }).strict();

export function contactable(id: string, blocked: string[]): Prisma.UserAccountWhereInput {
  return {
    id: { notIn: [id, ...blocked] }, authControllers: { some: {} },
    OR: [
      { inboxSettings: null },
      { inboxSettings: { is: { allowMessages: true, NOT: { blocked: { has: id } } } } }
    ]
  };
}

// Consent and device changes serialize with deliveries. Accounts always exist,
// including before the first settings edit. Lock both sides in a stable order.
export function withInboxLock<T>(ids: string[], action: (tx: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "UserAccount" WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`;
    return action(tx);
  });
}
