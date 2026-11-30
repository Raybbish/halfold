/* ---------- plans and recording time: what the screens work out from GET /home billing ----------
   The designer's 74-billing.js (handoff of 2026-11-26), without its screens (pages/Plan.tsx, pages/Pricing.tsx). Every number
   comes from the server (S.billing, src/types.ts BillingView); with no billing from the server nothing here shows. */
import { CONFIG } from "../config";
import { api } from "../api/api";
import type { HttpError } from "../api/http";
import { store } from "../lib/store";
import { S } from "../state/app";
import { toast } from "../state/overlay";
import { loc } from "../i18n";

/* 5400 -> "1 h 30 min" / "1 小時 30 分鐘"; 0 -> "0 min". */
export const hrs = (sec: number) => { const m = Math.max(0, Math.round((sec || 0) / 60)), h = Math.floor(m / 60), r = m % 60;
  return loc((h ? h + " h" : "") + (h && r ? " " : "") + (r || !h ? r + " min" : ""), (h ? h + " 小時" : "") + (h && r ? " " : "") + (r || !h ? r + " 分鐘" : "")); };
/* 118 -> "HK$118", 8.4 -> "HK$8.4": the server's figures, to one decimal place. */
export const money = (n: number) => ((S.billing && S.billing.currency) || CONFIG.PRICING.currency) + String(Math.round((+n || 0) * 10) / 10);
export const share100 = (a: number, b: number) => b > 0 ? Math.max(0, Math.min(100, a / b * 100)) : 0;

/* A course the student records for the class: enough classmates read its shared notes, so recording it is free. */
export const courseFree = (id: string | null | undefined) => !!(S.billing && S.billing.classFree.some(x => x.free && x.courseId === id));
/* The free plan with no recording time left this week, in a course that is not free: a lecture that records would be
   refused (402 free_quota), so the window that explains it opens first, before the microphone is asked for. */
export const quotaBlocked = (id: string | null | undefined) => { const b = S.billing; return !!(b && b.plan === "free" && b.free.leftSeconds <= 0 && !courseFree(id)); };
/* The server refused a lecture that records for lack of recording time (402, or 429 weekly_cap). */
export const isQuota = (e: unknown) => { const s = (e as HttpError | null)?.status; return s === 402 || s === 429; };

/* The billing the screens show, again from the server (after turning pay as you go on or off, say). */
export async function reloadBilling() { const r = await api.getHome(); S.billing = r.billing || null; }

/* A code from a classmate's link (#/r/CODE, state/router.ts), kept on this device: "promo" fills the plan page's field;
   "promoSignUp" is a code that came before signing in, used once, quietly, after GET /home on an account that has used no
   code yet (a code the account cannot take is dropped without a word; an account made with it at sign-up, where it was
   also the invite code, already has it). A code that came while signed in waits in the field, so that a refusal shows
   the server's reason. */
export const PROMO_RE = /^[A-Za-z0-9]{4,12}$/;
export function keepPromo(code: string, signedIn: boolean) { store.set("promo", code); if (signedIn) store.del("promoSignUp"); else store.set("promoSignUp", code); }
export const forgetPromo = () => { store.del("promo"); store.del("promoSignUp"); };
export async function useSavedPromo() { const c = store.get("promoSignUp"), b = S.billing;
  if (!c || !b) return;
  forgetPromo();
  if (b.promo.applied) return;
  try { const r = await api.applyPromo(c); S.billing = r.billing; toast("Promo code added."); } catch (e) { /* not for this account */ } }
