// Pure bill maths, shared by the live preview (browser) and the server action.

export const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Splits `amount` across meters in proportion to their units.
 * rate = amount / totalUnits. Charges are rounded to paisa; any rounding
 * remainder goes to the biggest user so the charges add up to `amount` exactly.
 */
export function splitBill(amount: number, units: number[]) {
  const totalUnits = round2(units.reduce((s, u) => s + u, 0));
  if (totalUnits <= 0 || amount <= 0) {
    return { totalUnits, rate: 0, charges: units.map(() => 0) };
  }
  const rate = amount / totalUnits;
  const charges = units.map((u) => round2(u * rate));
  const diff = round2(amount - charges.reduce((s, c) => s + c, 0));
  if (diff !== 0) {
    const biggest = units.indexOf(Math.max(...units));
    charges[biggest] = round2(charges[biggest] + diff);
  }
  return { totalUnits, rate, charges };
}

/** What the main meter actually cost this period. */
export const billAmount = (carriedIn: number, recharged: number, leftover: number) =>
  round2(carriedIn + recharged - leftover);
