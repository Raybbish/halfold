/* How a lecture's seconds are paid for. Pure: the caller works out the allowance, this only divides the seconds. */

export type PlanId = "free" | "payg" | "term";
export type Covered = "free" | "payg" | "term" | "class";

/* What is left to spend when a lecture is counted. free/bonus in seconds; capLeftCents is what the month's ceiling still lets be charged. */
export interface Allowance { plan: PlanId; classFree: boolean; freeLeft: number; bonusLeft: number; capLeftCents: number; balanceCents: number; centsPerHour: number }
/* free, bonus, paid, debt in seconds (they add up to the lecture's seconds, except past the ceiling where paid is not charged); cents: what is taken from the balance. */
export interface Split { covered: Covered; free: number; bonus: number; paid: number; debt: number; cents: number }

/* Rounded to the cent so a lecture's price does not depend on how it was cut up. */
export const centsFor = (seconds: number, centsPerHour: number) => Math.round(seconds * centsPerHour / 3600);

export function split(seconds: number, a: Allowance): Split {
  if (a.classFree) return { covered: "class", free: 0, bonus: 0, paid: 0, debt: 0, cents: 0 };
  if (a.plan === "term") return { covered: "term", free: 0, bonus: 0, paid: 0, debt: 0, cents: 0 };
  const free = Math.min(seconds, Math.max(0, a.freeLeft));
  let rest = seconds - free;
  const bonus = Math.min(rest, Math.max(0, a.bonusLeft));
  rest -= bonus;
  const out: Split = { covered: a.plan, free, bonus, paid: 0, debt: 0, cents: 0 };
  if (a.plan === "payg") {
    if (a.capLeftCents <= 0) { out.paid = rest; return out; }   // past the ceiling nothing is charged, whatever the balance
    const toCap = a.capLeftCents * 3600 / a.centsPerHour;       // seconds that still cost money this month
    const need = rest <= toCap ? centsFor(rest, a.centsPerHour) : a.capLeftCents;   // seconds beyond the ceiling are free
    if (a.balanceCents >= need) { out.paid = rest; out.cents = need; return out; }
    out.cents = Math.max(0, a.balanceCents);   // the balance stops at 0; the seconds it cannot pay are owed to next week
    out.paid = Math.min(Math.floor(out.cents * 3600 / a.centsPerHour), toCap, rest);
    out.debt = rest - out.paid;
    return out;
  }
  out.debt = rest;
  return out;
}

const nextWeek = (week: string) => { const d = new Date(week + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10); };

/* Seconds still owed when `week` starts: each week pays back `weeklySeconds` of what is owed, and its own debt is added after. Weeks without lectures pay back too. */
export function carryInto(week: string, debts: { week: string; seconds: number }[], weeklySeconds: number): number {
  const by = new Map<string, number>();
  for (const d of debts) if (d.week < week) by.set(d.week, (by.get(d.week) ?? 0) + d.seconds);
  if (!by.size) return 0;
  let carry = 0;
  for (let w = [...by.keys()].sort()[0]; w < week; w = nextWeek(w)) carry = Math.max(0, carry - weeklySeconds) + (by.get(w) ?? 0);
  return carry;
}
