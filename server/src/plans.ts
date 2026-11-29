/* What recording costs: server/plans.json (or the file PLANS_FILE names), read once at start. The rules are in
   docs/superpowers/specs/2026-11-29-billing-design.md (规则, 配置): free recording time every week (free.weeklyHours,
   back to full on Monday), then pay as you go from a prepaid balance (payg, per hour, at most monthlyCap a month), or a
   semester pass paid once (term) that runs to the first of term.ends at least term.minDays away. Paid plans stop at
   paid.weeklyHours a week. Money is in whole units of `currency` (398 = HK$398); hours may be fractional. */
import fs from "node:fs";
import { z } from "zod";
import { addDays } from "./time";

const hours = z.number().finite().nonnegative();
const amount = z.number().finite().positive();
const whole = z.number().int().positive();
/* A real date ("2026-02-30" is not one). */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => { const t = Date.parse(d + "T00:00:00Z"); return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d; }, "not a date");

export const PriceBookSchema = z.strictObject({
  currency: z.string().regex(/^[A-Za-z]{3}$/),
  free: z.strictObject({ weeklyHours: hours, audioDays: whole.nullable() }),   // audioDays: how long a free student's recordings are kept; null = for good
  payg: z.strictObject({ ratePerHour: amount, monthlyCap: amount, topUpOptions: z.array(whole).min(1), minTopUp: whole, maxTopUp: whole })
    .superRefine((p, ctx) => {
      if (p.minTopUp > p.maxTopUp) ctx.addIssue({ code: "custom", path: ["minTopUp"], message: "minTopUp is more than maxTopUp" });
      p.topUpOptions.forEach((n, i) => { if (n < p.minTopUp || n > p.maxTopUp) ctx.addIssue({ code: "custom", path: ["topUpOptions", i], message: "not between minTopUp and maxTopUp" }); });
    }),
  paid: z.strictObject({ weeklyHours: z.number().finite().positive() }),
  /* ends: the last day of each semester, as the school's calendar has it. */
  term: z.strictObject({ price: amount, ends: z.array(day).refine(e => e.every((d, i) => i === 0 || d > e[i - 1]), "the last days must be in order, earliest first, each once"), minDays: z.number().int().nonnegative() }),
  promo: z.strictObject({ bonusHours: hours, newAccountDays: whole }),
  referral: z.strictObject({ bonusHours: hours }),
  classReaders: whole
});
export type PriceBook = z.infer<typeof PriceBookSchema>;

export function readPlans(text: string, where = "plans.json"): PriceBook {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { throw new Error(`${where} is not valid JSON: ${(e as Error).message}`); }
  /* The format before 2026-11-29: plans with monthly limits and passes. Refused rather than read as something else. */
  if (raw && typeof raw === "object" && Array.isArray((raw as { plans?: unknown }).plans))
    throw new Error(`${where}: the format changed on 2026-11-29: plans and passes are replaced by weekly free time, pay as you go and the semester pass ("free", "payg", "paid", "term", "promo", "referral", "classReaders"). See the 配置 section of docs/superpowers/specs/2026-11-29-billing-design.md, or copy server/plans.json from the repository.`);
  const r = PriceBookSchema.safeParse(raw);
  if (!r.success) throw new Error(`${where}: ${r.error.issues.map(i => (i.path.length ? i.path.join(".") + ": " : "") + i.message).join("; ")}`);
  return r.data;
}
export const loadPlans = (file: string) => readPlans(fs.readFileSync(file, "utf8"), file);

/* The last day of a semester pass bought on `today`: the first semester end at least minDays away, so a pass bought in
   the last weeks of a semester runs to the end of the next one. null: no such date, and the pass is not sold. */
export function termEndsOn(b: PriceBook, today: string): string | null {
  const from = addDays(today, b.term.minDays);
  return b.term.ends.find(d => d >= from) ?? null;
}
/* The semester a day falls in: it ends on the first semester end on or after the day, and starts after the end before
   that (start null for the first semester listed). null after the last end listed. */
export function semesterOf(b: PriceBook, day: string): { start: string | null; end: string } | null {
  const i = b.term.ends.findIndex(d => d >= day);
  return i < 0 ? null : { start: i > 0 ? b.term.ends[i - 1] : null, end: b.term.ends[i] };
}

const SYMBOL: Record<string, string> = { HKD: "HK$", USD: "US$", CNY: "¥", SGD: "S$", TWD: "NT$", GBP: "£", EUR: "€" };
/* What the front end puts before an amount ("HK$"); a currency without a symbol here is shown by its code. */
export const symbol = (currency: string) => SYMBOL[currency.toUpperCase()] ?? currency.toUpperCase();
/* "1.5 hours", "15 hours", "1 hour". */
export const hoursText = (h: number) => { const n = +h.toFixed(2); return n === 1 ? "1 hour" : `${n} hours`; };
export function money(currency: string, amount: number) {
  const c = currency.toUpperCase(), n = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return SYMBOL[c] ? SYMBOL[c] + n : `${n} ${c}`;
}
/* An amount in whole units of the currency, as Stripe takes it: the smallest unit (HK$398 -> 39800). */
export const minorUnits = (amount: number) => Math.round(amount * 100);
