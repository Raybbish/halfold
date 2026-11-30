/* ---------- sample build: a plan and recording time to look at ----------
   The sample build has no server, so GET /home's billing (INTEGRATION.md 3.6, src/types.ts BillingView) is made here from a
   few switches, at the prices of CONFIG.PRICING. Nothing is charged: turning pay as you go on, adding money and buying the
   semester pass only change these switches (api.ts answers {url: null, demo: true}), and the plan page's "Sample data"
   box switches between the states (pages/Plan.tsx, demo()). The dates are the sample data's: today is Wed 11 Nov 2026. */
import { CONFIG } from "../config";
import type { BillingView } from "../types";
import { DATA } from "./mock";

export type DemoState = "free" | "used" | "payg" | "term" | "class";
export const mockBill = { plan: "free" as "free" | "payg" | "term", used: 2400, balance: 0, monthSeconds: 0, promo: null as string | null, bonus: 0, classFree: false };
export const MOCK_REF = "JS4M27";   // the sample student's own promo code

const P = () => CONFIG.PRICING;
export function mockBilling(): BillingView {
  const p = P(), b = mockBill, weekly = Math.round(p.freeWeeklyHours * 3600), amount = Math.min(p.monthlyCap, Math.round(b.monthSeconds / 3600 * p.ratePerHour * 10) / 10);
  const shared = [...new Set(DATA.lectures.filter(l => l.shareUrl).map(l => l.course))];
  const ids = b.classFree && !shared.length && DATA.courses[0] ? [DATA.courses[0].id] : shared;
  return { plan: b.plan, currency: p.currency,
    free: { weeklySeconds: weekly, leftSeconds: Math.max(0, weekly + b.bonus - b.used), bonusSeconds: Math.max(0, Math.min(b.bonus, weekly + b.bonus - b.used)), resetsOn: "2026-11-16" },
    paid: { weeklySeconds: p.paidWeeklyHours * 3600, usedSeconds: b.used },
    payg: { ratePerHour: p.ratePerHour, monthlyCap: p.monthlyCap, monthSeconds: b.monthSeconds, monthAmount: amount, billOn: "2026-11-30", method: b.plan === "payg" ? "balance" : null, cardLast4: "", balance: b.balance, topUpOptions: [50, p.monthlyCap, p.monthlyCap * 2] },
    term: { price: p.termPrice, endsOn: "2026-12-23" },
    classReaders: p.classReaders,
    classFree: DATA.courses.filter(c => ids.includes(c.id)).map(c => ({ courseId: c.id, code: c.code, readers: b.classFree ? p.classReaders : 3, needed: p.classReaders, free: b.classFree })),
    promo: { applied: b.promo, bonusSeconds: p.promoBonusHours * 3600 },
    referral: { code: MOCK_REF, signups: 2, paid: 0, earned: 0, sharePct: 0, bonusSecondsPerSignup: 3600 } };
}

/* The states the plan page's sample box switches between. */
export function demoState(x: DemoState) { const b = mockBill, weekly = Math.round(P().freeWeeklyHours * 3600);
  if (x === "class") { b.classFree = !b.classFree; return; }
  Object.assign(b, { plan: x === "used" ? "free" : x, used: x === "used" ? weekly + b.bonus : 2400, monthSeconds: x === "payg" ? 9000 : 0, balance: x === "payg" ? Math.max(b.balance, 42) : b.balance, classFree: false }); }

/* What the server would refuse (POST /lectures, a lecture that records): 402 or 429 with its reason. */
export function mockRefusal(courseId: string): Error | null { const v = mockBilling(), free = v.classFree.some(x => x.free && x.courseId === courseId);
  const no = (status: number, reason: string, message: string) => Object.assign(new Error(message), { status, reason });
  if (v.plan === "free" && v.free.leftSeconds <= 0 && !free) return no(402, "free_quota", "You have used this week's free recording time. It is back on Monday 16 Nov.");
  if (v.plan === "payg" && v.free.leftSeconds <= 0 && v.payg.balance <= 0 && v.payg.monthAmount < v.payg.monthlyCap && !free) return no(402, "balance_empty", "Your balance and this week's free recording time are used up.");
  return null;
}
