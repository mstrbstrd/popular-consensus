// Study 04. Invented CAD costs for one study, with no sales or extra releases
// per buyer. This calculation neither secures funds nor settles a claim.
const fixedCents = 100_000;
const invitationPerPersonCents = 10;
const rewardPerCompletionCents = 200;
const processingPerCompletionCents = 40;
const completionCents = rewardPerCompletionCents + processingPerCompletionCents;

export function funding(invited, expectedCompletions, budgetCents = 2_500_000) {
  if (!Number.isInteger(invited) || invited < 1 || invited > 1_000_000) {
    throw new RangeError("Expected 1 to 1,000,000 invited members");
  }
  if (!Number.isFinite(expectedCompletions) || expectedCompletions < 0 || expectedCompletions > invited) {
    throw new RangeError("Expected completions must fit the invited population");
  }
  if (!Number.isSafeInteger(budgetCents) || budgetCents < 0) {
    throw new RangeError("Expected a nonnegative budget in whole cents");
  }

  // ECO-01/02. Every invitee has a paid place. A completed civic reply earns
  // the same fee even if permission is declined or the report is withheld.
  const invitations = invited * invitationPerPersonCents;
  const expectedVariableCents = invitations + Math.round(expectedCompletions * completionCents);
  const requiredReserveCents = fixedCents + invitations + invited * completionCents;
  const affordableInvitations = Math.max(0,
    Math.floor((budgetCents - fixedCents) / (invitationPerPersonCents + completionCents)));

  // Round up only the final unit price. With no replies there is no denominator.
  const breakEvenCents = expectedCompletions === 0 ? null :
    completionCents + Math.ceil((fixedCents + invitations) / expectedCompletions);
  if (breakEvenCents !== null && !Number.isSafeInteger(breakEvenCents)) {
    throw new RangeError("Break-even funding exceeds the safe integer range");
  }

  return Object.freeze({
    currency: "CAD", invited, expectedCompletions, budgetCents,
    fixedCents, invitationPerPersonCents, rewardPerCompletionCents, processingPerCompletionCents,
    expectedVariableCents, expectedSpendCents: fixedCents + expectedVariableCents,
    requiredReserveCents, shortfallCents: Math.max(0, requiredReserveCents - budgetCents),
    funded: budgetCents >= requiredReserveCents, breakEvenCents, affordableInvitations
  });
}
