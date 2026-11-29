/* Promo codes (docs/superpowers/specs/2026-11-29-billing-design.md, 推广码). Two kinds: a student's own referral code
   (billing_state.referral_code, made the first time it is needed) and a campaign code made with `npm run promo` (the
   promo_codes table). Either adds recording time to a new account once, and either works as the invite code of a new
   email at sign-in (login.ts). A referral code also remembers whose it is, so that its owner gets an hour when the new
   student's first lecture has its notes (billing.ts noted). */
import { randomInt } from "node:crypto";
import type { Store, UserRow } from "./db";
import { fail } from "./http/errors";
import { hoursText, type PriceBook } from "./plans";
import { addDays, startOfDay } from "./time";

/* Codes are typed by hand from a poster or a message, so no spaces, any case. */
export const normPromo = (code: unknown) => (typeof code === "string" ? code : "").replace(/\s+/g, "").toUpperCase();

/* Capitals and digits without O, 0, I and 1, which look alike. */
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const makeCode = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

/* A code nobody has: not another student's referral code, not a campaign code, not an invite code (they share the
   box at sign-in, and an invite code is matched first). */
const taken = (store: Store, code: string) =>
  !!store.db.prepare("SELECT 1 FROM billing_state WHERE referral_code = ? UNION ALL SELECT 1 FROM promo_codes WHERE code = ? UNION ALL SELECT 1 FROM users WHERE invite_code = ?")
    .get(code, code, code.toLowerCase());

/* The student's own referral code; made (and kept) the first time it is asked for. */
export function referralCode(store: Store, userId: string): string {
  return store.atomic(() => {
    const have = store.billingState(userId).referral_code;
    if (have) return have;
    let code = makeCode();
    while (taken(store, code)) code = makeCode();
    store.setBillingState(userId, { referral_code: code });
    return code;
  });
}

export type PromoFound = { kind: "referral"; owner: UserRow; seconds: number } | { kind: "campaign"; code: string; seconds: number };

/* What a code is, if it can still be used: a campaign code that is past its last day (`until`, a day in the school's time
   zone) or used as many times as it allows is not found. */
export function findPromo(store: Store, book: PriceBook, code: string, at = new Date(), timeZone = "Asia/Hong_Kong"): PromoFound | null {
  const c = normPromo(code);
  if (!c) return null;
  const owner = store.db.prepare("SELECT user_id FROM billing_state WHERE referral_code = ?").get(c) as { user_id: string } | undefined;
  const user = owner && store.user(owner.user_id);
  if (user) return { kind: "referral", owner: user, seconds: Math.round(book.promo.bonusHours * 3600) };
  const row = store.db.prepare("SELECT * FROM promo_codes WHERE code = ?").get(c) as { code: string; seconds: number; until: string | null; max_uses: number | null; uses: number } | undefined;
  if (!row) return null;
  if (row.until && at.getTime() >= startOfDay(addDays(row.until, 1), timeZone).getTime()) return null;
  if (row.max_uses !== null && row.uses >= row.max_uses) return null;
  return { kind: "campaign", code: row.code, seconds: row.seconds };
}

/* One transaction: nothing is kept when any part fails. Each code used is logged (ids and the code). */
export function usePromo(store: Store, book: PriceBook, userId: string, code: string, at = new Date(), timeZone = "Asia/Hong_Kong") {
  const used = store.atomic(() => {
    const found = findPromo(store, book, code, at, timeZone) ?? fail(404, "That promo code is not valid. Check it and try again.");
    const user = store.user(userId) ?? fail(404, "That account does not exist.");
    if (store.billingState(userId).promo_used) fail(409, "You have already used a promo code.");
    const since = user.signed_up_at ? Date.parse(user.signed_up_at) : NaN;
    if (!(at.getTime() - since <= book.promo.newAccountDays * 86400_000)) fail(409, `Promo codes are for new accounts, in the first ${book.promo.newAccountDays} days.`);
    if (found.kind === "referral" && found.owner.id === userId) fail(400, "You cannot use your own code. Share it with a friend instead.");
    const label = found.kind === "referral" ? normPromo(code) : found.code;
    if (!store.addBonus(userId, found.seconds, "promo:" + label)) fail(409, "You have already used this promo code.");
    store.setBillingState(userId, { promo_used: label, referred_by: found.kind === "referral" ? found.owner.id : undefined });
    if (found.kind === "campaign" && Number(store.db.prepare("UPDATE promo_codes SET uses = uses + 1 WHERE code = ? AND (max_uses IS NULL OR uses < max_uses)").run(found.code).changes) !== 1)
      fail(404, "That promo code is not valid. Check it and try again.");
    return { found, label };
  });
  const { found, label } = used;
  console.log(`[billing] promo code ${label} used by student ${userId} (${found.kind === "referral" ? "referral of " + found.owner.id : "campaign"}): ${hoursText(found.seconds / 3600)} added`);
}
