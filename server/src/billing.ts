/* Billing by recording time (docs/superpowers/specs/2026-11-29-billing-design.md; it replaces the plans, limits and passes
   of DESIGN.md 第四阶段 and 一次付清和退款). What each lecture's recording used, which plan the student is on, whether a
   new lecture may start, the numbers of GET /home billing and the cards of GET /plans, and what Stripe tells us back.

   Free time: free.weeklyHours a week (plans.json), back to full on Monday 00:00 in config.timezone. A lecture that goes
   past it is recorded to the end anyway; the seconds past it are owed and come off the next weeks' free time. Promo time
   (the bonus table) is used after the week's free time and does not expire. Pay as you go (billing_state.payg_on) pays
   what is past the free time from the prepaid balance, at most payg.monthlyCap a calendar month. The semester pass
   (billing_state.term_until) covers everything until it ends. Paid plans stop at paid.weeklyHours a week.

   The ledger (db.ts usage, money): each lecture that records has one usage row, written when its length is known
   (counted, from the pipeline) and rewritten when the length is read again; its charge is a money row of its own. A
   lecture is counted in the week and month its recording arrived (media_at; a live recording: when it began), against
   what the student's other lectures of that week and month had used: the earlier lectures are never divided again. A
   lecture that fails is dropped from the ledger (failed); a deleted one stays. The balance is the sum of the money
   table: top ups (+), lecture charges (-), refunds of top ups (-). A lecture never takes it below 0; a refund can.

   What Stripe says comes from the webhook (POST /api/stripe/webhook); so that a missed webhook does not lose a payment,
   GET /home and GET /plans also ask Stripe about the student's Checkouts of the last day that are still open (refresh).
   A Checkout's kind (checkouts.kind) says what it bought: "term", the semester pass (POST /checkout, buyTerm), or
   "topup", money added to the balance (POST /billing/topup, topUp). */
import type { BillingView, Plans } from "../../src/types";
import type { Config } from "./config";
import type { CheckoutRow, LectureRow, Store, UsageRow, UserRow } from "./db";
import { fail } from "./http/errors";
import { carryInto, split, type Allowance, type PlanId } from "./meter";
import { isLive, type Meter } from "./pipeline";
import { normPromo, referralCode, usePromo } from "./promo";
import { hoursText, minorUnits, money, semesterOf, symbol, termEndsOn } from "./plans";
import type { CheckoutInfo, PaymentEvent, Payments } from "./pay/stripe";
import { readCharge, readCheckout, readDispute } from "./pay/stripe";
import { addDays, localDate, monthKey, monthOf, shortDate, startOfDay, weekOf } from "./time";

const OPEN_CHECKOUT_MS = 86400_000;   // a Stripe Checkout link works for 24 hours
const HOUR = 3600;
/* Where Stripe sends the student back after paying or cancelling, after the site's address: the settings page, which
   shows the plans and the balance until the front end has its plan page. The front-end PR that adds #/plan changes this
   to "/#/plan" (and API-CHANGES.md 17 with it). */
export const PAID_RETURN = "/#/settings";
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/* A semester pass that ends on `day` (YYYY-MM-DD) runs until the end of that day in the time zone: billing_state
   term_until is that instant (the start of the next day). termLastDay turns it back into the day. */
export const termUntil = (day: string, timeZone: string) => startOfDay(addDays(day, 1), timeZone).toISOString();
export const termLastDay = (until: string, timeZone: string) => localDate(new Date(Date.parse(until) - 1), timeZone);

const total = (rows: UsageRow[], k: "seconds" | "free_seconds" | "paid_seconds" | "amount_cents") => rows.reduce((n, u) => n + u[k], 0);
const units = (cents: number) => Math.round(cents / 10) / 10;   // cents -> currency units, to one decimal (the designer's figures)
const isCents = (n: number | null): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;
/* When a lecture's recording arrived, which decides its week and month: a live recording when it began (a lecture that
   began on Sunday night stays in that week, however late its notes are written); an upload or a link when the file
   came or the link was pasted. */
const mediaAt = (l: LectureRow) => isLive(l) ? l.created_at : l.media_at ?? l.created_at;
/* How long a lecture not counted yet is so far: the length read, else the live audio received, else the length of an
   upload's file read when it arrived (POST /lectures/:id/recording) or the one the browser gave when it was finished. */
const soFar = (l: LectureRow) => l.duration ?? (l.live_audio > 0 ? l.live_audio : l.client_duration ?? 0);

/* What the student has left in a week and a month, and the recording of that week. owing: what the lectures still in
   progress that week would owe to the weeks after, on top of the ledger's debt. */
interface Standing { plan: PlanId; week: string; month: string; a: Allowance; weekSeconds: number; owing: number }
export type LiveLimit = { left: number; by: "free" | "balance" | "weekly" | null };

export class Billing implements Meter {
  constructor(private readonly d: { config: Config; store: Store; payments: Payments | null }) {}
  get payments() { return this.d.payments; }
  private get book() { return this.d.config.plans; }
  private get tz() { return this.d.config.timezone; }

  /* ---------- which plan ---------- */
  planOf(userId: string, at = new Date()): PlanId {
    const s = this.d.store.billingState(userId);
    if (s.term_until && Date.parse(s.term_until) > at.getTime()) return "term";
    return s.payg_on ? "payg" : "free";
  }
  /* Whether the student's recordings are kept for good now (audio.ts keptUntil, GET /home usage.audioDays): while the
     semester pass runs, and on pay as you go once a top up has been paid. Turning pay as you go on costs nothing, so on
     its own it keeps them no longer than the free plan does. */
  keepsForGood(userId: string, at = new Date()) {
    const plan = this.planOf(userId, at);
    return plan === "term" || (plan === "payg" && this.d.store.paidTopUp(userId));
  }
  /* When paid time last ended (ISO): a semester pass that is over, or pay as you go turned off, whichever was later.
     Recordings of a student back on the free plan are kept free.audioDays from that day (audio.ts keptUntil). */
  paidEnd(userId: string, at = new Date()): string | null {
    const s = this.d.store.billingState(userId);
    const ended = [s.term_until && Date.parse(s.term_until) <= at.getTime() ? s.term_until : null, s.payg_off_at].filter((x): x is string => !!x);
    return ended.length ? ended.reduce((x, y) => Date.parse(y) > Date.parse(x) ? y : x) : null;
  }
  /* Recordings of a course whose class reads the student's shared notes are free. The semester is the one the day of `at`
     is in; readers are kept per semester (readerCame), so each semester starts over, returning classmates included. The
     course is free from the day the classReaders-th reader arrived (an `at` earlier than that is not) to the semester's
     last day. A day after the last semester of plans.json has no semester: no readers count. */
  classFree(courseId: string, at = new Date()): { readers: number; free: boolean; until: string | null } {
    const b = this.book, tz = this.tz, day = localDate(at, tz), sem = semesterOf(b, day);
    if (!sem) return { readers: 0, free: false, until: null };
    const readers = this.d.store.readers(courseId, sem.end, startOfDay(addDays(day, 1), tz).toISOString()), free = readers >= b.classReaders;
    return { readers, free, until: free ? sem.end : null };
  }
  /* A signed-in account opened or saved the course's shared notes, now: counted once for this semester. Nothing is kept
     on a day with no semester in plans.json. The reader that makes the course free is logged (the spec keeps no other
     guard against a student's own second accounts). */
  readerCame(courseId: string, readerId: string, at = new Date()) {
    const { store } = this.d, sem = semesterOf(this.book, localDate(at, this.tz));
    if (!sem || !store.addReader(courseId, readerId, sem.end, at.toISOString())) return;
    const n = store.readers(courseId, sem.end);
    if (n === this.book.classReaders)
      console.log(`[billing] course ${courseId} of student ${store.courseById(courseId)?.user_id} has ${n} class readers this semester (the last: ${readerId}): free to record until ${sem.end}`);
  }
  private freeCourse(courseId: string, at: Date) { return this.classFree(courseId, at).free; }

  /* ---------- the ledger ---------- */
  /* From what the student's lectures used, every one but `except` (the lecture being counted, so that counting it again
     gives the same split). */
  private ledger(userId: string, plan: PlanId, week: string, month: string, except = ""): Standing {
    const { store } = this.d, b = this.book, weekly = b.free.weeklyHours * HOUR, mine = except ? store.usage(except) : undefined;
    const inWeek = store.usageInWeek(userId, week).filter(u => u.lecture_id !== except);
    const inMonth = store.usageInMonth(userId, month).filter(u => u.lecture_id !== except);
    const owed = store.debtsBefore(userId, week).map(x => mine && x.week === mine.week ? { ...x, seconds: x.seconds - mine.debt_seconds } : x);
    return { plan, week, month, weekSeconds: total(inWeek, "seconds"), owing: 0, a: {
      plan, classFree: false,
      freeLeft: weekly - carryInto(week, owed, weekly) - total(inWeek, "free_seconds"),
      bonusLeft: store.bonusTotal(userId) - store.bonusUsed(userId, except),
      capLeftCents: Math.round(b.payg.monthlyCap * 100) - total(inMonth, "amount_cents"),
      balanceCents: store.balanceCents(userId) + (mine?.amount_cents ?? 0),
      centsPerHour: Math.round(b.payg.ratePerHour * 100)
    } };
  }
  /* What the student has now, the lectures still being recorded or made counted as if they were done (two lectures at
     once cannot both use the last minutes), each as it will be counted: one in a course free for its class uses no free
     time or balance, only the week's hours. `when`: the week and month to look at (default: those of `at`). `except`:
     a lecture left out (its own file sent again). */
  private standing(userId: string, at: Date, when = at, except = ""): Standing {
    const tz = this.tz, week = weekOf(when, tz), st = this.ledger(userId, this.planOf(userId, at), week, monthKey(when, tz), except);
    for (const l of this.d.store.inProgress(userId)) {
      /* Slides being matched to notes (refile) change nothing about the recording: a lecture from before this billing
         has no usage row, and is not counted for it. */
      if (l.id === except || l.refile || weekOf(new Date(mediaAt(l)), tz) !== week) continue;
      const s = split(soFar(l), { ...st.a, classFree: this.freeCourse(l.course_id, new Date(mediaAt(l))) });
      st.a.freeLeft -= s.free; st.a.bonusLeft -= s.bonus; st.a.capLeftCents -= s.cents; st.a.balanceCents -= s.cents; st.weekSeconds += soFar(l); st.owing += s.debt;
    }
    return st;
  }
  private freeLeft(a: Allowance) { return Math.max(0, a.freeLeft) + Math.max(0, a.bonusLeft); }
  /* The Monday free time is back after the standing's week. What is owed (by that week's lectures too, those in progress
     included) is paid back a week's free time at a time, so after a long lecture next week's can all go to it: the
     first week from next Monday that has some free time left. */
  private backOn(userId: string, st: Standing) {
    const weekly = this.book.free.weeklyHours * HOUR, next = addDays(st.week, 7);
    if (weekly <= 0) return next;   // no free time at all on this server: nothing comes back
    const owed = [...this.d.store.debtsBefore(userId, next), ...(st.owing > 0 ? [{ week: st.week, seconds: st.owing }] : [])];
    let w = next;
    while (weekly - carryInto(w, owed, weekly) <= 0) w = addDays(w, 7);
    return w;
  }

  /* The pipeline (Meter): the lecture's length is known, or read again. A saved copy of shared notes and a study pack
     from slides alone record nothing. Divided by the plan the student is on now. The ledger read and the row written
     from it are one transaction: the charge is written against the very balance and month it was worked out from. A
     lecture free for its class is logged (lectures moved into such a course are not guarded against otherwise). */
  counted(lectureId: string, at = new Date()) {
    const { store } = this.d;
    const free = store.atomic(() => {
      const l = store.lecture(lectureId);
      if (!l || l.copied_from || (l.source === "slides" && !l.recording_file)) return null;
      const seconds = l.duration ?? l.client_duration ?? l.live_audio, media = mediaAt(l), from = new Date(media);
      const st = this.ledger(l.user_id, this.planOf(l.user_id, at), weekOf(from, this.tz), monthKey(from, this.tz), l.id);
      const s = split(seconds, { ...st.a, classFree: this.freeCourse(l.course_id, from) });
      store.putUsage({ lecture_id: l.id, user_id: l.user_id, course_id: l.course_id, media_at: media, week: st.week, month: st.month, seconds,
        free_seconds: s.free, bonus_seconds: s.bonus, debt_seconds: s.debt, paid_seconds: s.paid, covered: s.covered, amount_cents: s.cents, updated_at: at.toISOString() });
      return s.covered === "class" ? { l, seconds } : null;
    });
    if (free) console.log(`[billing] lecture ${free.l.id} of student ${free.l.user_id} (course ${free.l.course_id}) counted free for its class: ${Math.round(free.seconds)} s`);
  }
  /* The lecture failed: the student got nothing from it, so it uses nothing (and its charge comes back). Try again counts it again. */
  failed(lectureId: string) { this.d.store.dropUsage(lectureId); }
  /* Notes saved. A student who came with someone's referral code makes that person's hour when their first lecture that
     counts has its notes: not for a slides-only pack or a saved copy (no usage row), and once (referral_rewarded), so
     that a pile of new addresses earns nothing before they have used Halfold. Runs after saveNotes, outside its transaction. */
  noted(lectureId: string) {
    const { store } = this.d, l = store.lecture(lectureId);
    if (!l || !store.usage(lectureId)) return;
    const owner = store.atomic(() => {
      const s = store.billingState(l.user_id);
      if (!s.referred_by || s.referral_rewarded) return null;
      store.addBonus(s.referred_by, Math.round(this.book.referral.bonusHours * HOUR), "referral:" + l.user_id);
      store.setBillingState(l.user_id, { referral_rewarded: 1 });
      return s.referred_by;
    });
    if (owner) console.log(`[billing] referral: student ${owner} got ${hoursText(this.book.referral.bonusHours)} for the first lecture with notes (${l.id}) of student ${l.user_id}`);
  }

  /* POST /billing/promo: a code given after signing up. */
  applyPromo(userId: string, code: unknown, at = new Date()): BillingView {
    usePromo(this.d.store, this.book, userId, normPromo(code), at, this.tz);
    return this.view(userId, at);
  }

  /* ---------- what is refused ---------- */
  /* Before a lecture that records starts (POST /lectures) and again when its recording arrives (an upload, a link):
     402 free_quota on the free plan with no free time left; 402 balance_empty on pay as you go with no free time, an
     empty balance and the month's ceiling not reached; 429 weekly_cap on a paid plan past its hours this week. A
     recording in progress is never stopped for these. `except`: the lecture whose file has just arrived, when it had one
     already (sent again): its earlier file is not counted against it. */
  checkStart(userId: string, courseId: string, at = new Date(), except = "") {
    const st = this.standing(userId, at, at, except), b = this.book, classFree = this.freeCourse(courseId, at);
    const left = this.freeLeft(st.a), back = left <= 0 ? shortDate(this.backOn(userId, st)) : "";
    if (!classFree && st.plan === "free" && left <= 0)
      fail(402, `You have used this week's free recording time. It is back on Monday ${back}. Until then you can still make a study pack from the slides alone, or see the plans in Settings.`, "free_quota");
    if (!classFree && st.plan === "payg" && left <= 0 && st.a.capLeftCents > 0 && st.a.balanceCents <= 0)
      fail(402, `Your balance and this week's free recording time are used up. Add money to your balance to record now, or wait until Monday ${back}, when the free time is back.`, "balance_empty");
    /* In a course recorded for the class the student may be on the free plan: not "paid plans". */
    if ((classFree || st.plan !== "free") && st.weekSeconds >= b.paid.weeklyHours * HOUR)
      fail(429, `You have recorded the ${hoursText(b.paid.weeklyHours)} a week ${classFree ? "Halfold allows, courses you record for your class included" : "that paid plans allow"}. Recording is back on Monday ${shortDate(addDays(st.week, 7))}. Until then you can still make a study pack from the slides alone.`, "weekly_cap");
  }
  /* How many more seconds of this live lecture can be recorded before the student's recording time runs out, and which
     limit that is: the free time (free plan), the balance (pay as you go, unless the month's ceiling is reached), the
     weekly hours of paid plans. Counted in the lecture's own week. Infinity, by null, when nothing limits it. */
  liveLimit(userId: string, l: LectureRow, at = new Date()): LiveLimit {
    const began = new Date(l.created_at), st = this.standing(userId, at, began, l.id), { a } = st, used = l.live_audio;
    const classFree = this.freeCourse(l.course_id, began), limits: LiveLimit[] = [];
    if (!classFree && st.plan === "free") limits.push({ left: this.freeLeft(a) - used, by: "free" });
    if (!classFree && st.plan === "payg") {
      const paid = a.capLeftCents <= 0 || a.balanceCents >= a.capLeftCents ? Infinity : Math.max(0, a.balanceCents) * HOUR / a.centsPerHour;
      limits.push({ left: this.freeLeft(a) + paid - used, by: "balance" });
    }
    if (classFree || st.plan !== "free") limits.push({ left: this.book.paid.weeklyHours * HOUR - st.weekSeconds - used, by: "weekly" });
    return limits.reduce((m, x) => x.left < m.left ? x : m, { left: Infinity, by: null });
  }
  liveLeft(userId: string, l: LectureRow, at = new Date()) { return this.liveLimit(userId, l, at).left; }

  /* ---------- GET /home billing ---------- */
  view(userId: string, at = new Date()): BillingView {
    const b = this.book, tz = this.tz, { store } = this.d, st = this.standing(userId, at), state = store.billingState(userId);
    const month = store.usageInMonth(userId, st.month);
    return {
      plan: st.plan, currency: symbol(b.currency),
      free: { weeklySeconds: Math.round(b.free.weeklyHours * HOUR), leftSeconds: Math.ceil(this.freeLeft(st.a)), bonusSeconds: Math.ceil(Math.max(0, st.a.bonusLeft)), resetsOn: this.backOn(userId, st) },
      paid: { weeklySeconds: Math.round(b.paid.weeklyHours * HOUR), usedSeconds: Math.round(st.weekSeconds) },
      payg: { ratePerHour: b.payg.ratePerHour, monthlyCap: b.payg.monthlyCap, monthSeconds: Math.round(total(month, "paid_seconds")), monthAmount: units(total(month, "amount_cents")),
        billOn: addDays(monthOf(at, tz).next, -1), method: state.payg_on ? "balance" : null, cardLast4: "", balance: units(store.balanceCents(userId)), topUpOptions: b.payg.topUpOptions },
      term: { price: b.term.price, endsOn: this.termEnd(userId, at) },
      classReaders: b.classReaders,
      classFree: store.sharedCourses(userId).map(c => { const f = this.classFree(c.id, at); return { courseId: c.id, code: c.code, readers: f.readers, needed: b.classReaders, free: f.free }; }),
      promo: { applied: state.promo_used, bonusSeconds: Math.round(b.promo.bonusHours * HOUR) },
      referral: { code: referralCode(store, userId), signups: store.referredCount(userId), paid: store.referredPaid(userId), earned: 0, sharePct: 0,
        bonusSecondsPerSignup: Math.round(b.referral.bonusHours * HOUR) }
    };
  }
  /* The last day of the student's own pass while it runs; else of a pass bought now (null: none is for sale). */
  private termEnd(userId: string, at: Date) {
    const s = this.d.store.billingState(userId);
    return this.planOf(userId, at) === "term" && s.term_until ? termLastDay(s.term_until, this.tz) : termEndsOn(this.book, localDate(at, this.tz));
  }

  /* ---------- GET /plans: the cards of the settings page, until the front end has the plan page ---------- */
  plans(userId: string, at = new Date()): Plans {
    const b = this.book, cur = b.currency, end = this.termEnd(userId, at), until = end ? shortDate(end, true) : "", keep = b.free.audioDays;
    return {
      current: this.planOf(userId, at) === "term" ? "term" : "free",
      plans: [
        { id: "free", name: "Free", priceText: "Free", features: [
          `${hoursText(b.free.weeklyHours)} of recording a week, back to full every Monday`,
          `Then pay as you go: ${money(cur, b.payg.ratePerHour)} an hour, at most ${money(cur, b.payg.monthlyCap)} a month`,
          keep === null ? "Recordings kept for good" : `Recordings kept for ${keep === 1 ? "1 day" : keep + " days"}`] },
        { id: "term", name: "Semester pass", priceText: until ? `${money(cur, b.term.price)} until ${until}` : money(cur, b.term.price), features: [
          `Every class until ${until || "the end of the semester"}, without using free time`,
          `Up to ${hoursText(b.paid.weeklyHours)} of recording a week`, "Recordings kept for good while it runs",
          "Pay once by card, Alipay or WeChat Pay. Does not renew."] }
      ]
    };
  }

  /* ---------- the semester pass ---------- */
  /* POST /checkout {planId: "term"} -> the Stripe Checkout page to send the student to; null when payments are not set up
     (the front end then says checkout is not connected yet). 409 while a pass runs (nothing is added to it: it would
     only be paid for twice) and when plans.json has no semester end left to sell. Nothing renews. */
  async buyTerm(user: UserRow, webBase: string, at = new Date()): Promise<string | null> {
    const { store } = this.d, pay = this.payments, tz = this.tz;
    if (pay) await this.closeOpen(pay, user.id, at);
    const running = this.planOf(user.id, at) === "term" ? store.billingState(user.id).term_until : null;
    if (running) fail(409, `You already have the semester pass, until ${shortDate(termLastDay(running, tz), true)}. It does not renew; you can buy the next one after that day.`);
    const ends = termEndsOn(this.book, localDate(at, tz));
    if (!ends) fail(409, "The semester pass is not on sale just now: no semester end is set for it. Please try again later.");
    if (!pay) return null;
    const name = `Halfold semester pass, until ${shortDate(ends!, true)}`, back = webBase + PAID_RETURN, amount = minorUnits(this.book.term.price);
    const r = await pay.createCheckout({
      productName: name, currency: this.book.currency.toLowerCase(), amount, successUrl: back, cancelUrl: back, userId: user.id, email: user.email,
      metadata: { user: user.id, kind: "term", until: ends!, amount: String(amount) }
    }).catch(e => { console.warn(`[billing] checkout for ${user.id}: ${(e as Error).message}`); return fail(502, "Halfold could not start the payment just now. Try again in a moment."); });
    /* checkouts.plan holds the pass's last day (YYYY-MM-DD), fixed now, so a plans.json changed before it is paid does not
       change what this Checkout bought. */
    store.addCheckout({ id: r.id, user_id: user.id, card: "term", kind: "term", amount, plan: ends! });
    return r.url;
  }
  /* npm run plan -- give --term-until: the pass until the end of `day` (an earlier day ends it), for a payment taken
     another way. No Checkout pays for it, so a refund of one of the student's Stripe passes later leaves it (takeBackTerm). */
  giveTerm(userId: string, day: string) {
    this.d.store.setBillingState(userId, { term_until: termUntil(day, this.tz), term_checkout: null });
  }
  /* The student's earlier Checkouts that are still open (another tab, a second click) are closed before a new one is
     made, so only the latest choice can be paid, not two by mistake. One that was paid meanwhile is applied instead, and
     the rules after this see it. */
  private async closeOpen(pay: Payments, userId: string, at: Date) {
    const { store } = this.d;
    for (const old of store.openCheckouts(userId, new Date(at.getTime() - OPEN_CHECKOUT_MS).toISOString())) {
      try { await pay.expireCheckout(old.id); store.closeCheckout(old.id, "expired"); }
      catch (e) {
        console.warn(`[billing] closing checkout ${old.id}: ${(e as Error).message}`);
        try { await this.applyCheckout(await pay.checkout(old.id)); } catch { /* refresh() tries again later */ }
      }
    }
  }

  /* ---------- pay as you go ---------- */
  /* POST /billing/payg {method} and DELETE /billing/payg. Everyone pays first and uses after (no card is kept, nothing is
     charged at the end of the month): the only method is the balance, and turning it on with nothing on it is allowed (the
     front end turns it on, then adds money). Off keeps the balance for later; payg_off_at is when paid time ended, from
     which the student's recordings are kept free.audioDays more (paidEnd). Turning it on or off again when it already
     is changes nothing: an "off" repeated later must not move that day and keep recordings longer. */
  setPayg(userId: string, on: boolean, method?: unknown, at = new Date()) {
    if (on && method !== undefined && method !== "balance") fail(400, "Pay as you go works by adding money first: choose Add money.");
    const { store } = this.d, was = !!store.billingState(userId).payg_on;
    if (on && !was) store.setBillingState(userId, { payg_on: 1, payg_since: at.toISOString() });
    if (!on && was) store.setBillingState(userId, { payg_on: 0, payg_off_at: at.toISOString() });
  }
  /* POST /billing/topup {amount}: a whole number of currency units from payg.minTopUp to payg.maxTopUp -> the Stripe
     Checkout page; null when payments are not set up. The amount is fixed in the Checkout's row (cents) and its
     metadata, and added to the balance once it is paid (credit). Opening it turns pay as you go on: money added is
     meant to be used. A top up while the semester pass runs is allowed and waits for the pass to end. */
  async topUp(user: UserRow, amount: unknown, webBase: string, at = new Date()): Promise<string | null> {
    const { store } = this.d, pay = this.payments, p = this.book.payg, cur = this.book.currency;
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount < p.minTopUp || amount > p.maxTopUp)
      return fail(400, `Choose a whole amount from ${money(cur, p.minTopUp)} to ${money(cur, p.maxTopUp)}.`);
    if (!pay) return null;
    await this.closeOpen(pay, user.id, at);
    const cents = minorUnits(amount), back = webBase + PAID_RETURN;
    const r = await pay.createCheckout({
      productName: `Halfold balance, ${money(cur, amount)}`, currency: cur.toLowerCase(), amount: cents, successUrl: back, cancelUrl: back, userId: user.id, email: user.email,
      metadata: { user: user.id, kind: "topup", amount: String(cents) }
    }).catch(e => { console.warn(`[billing] top up checkout for ${user.id}: ${(e as Error).message}`); return fail(502, "Halfold could not start the payment just now. Try again in a moment."); });
    store.addCheckout({ id: r.id, user_id: user.id, card: "topup", kind: "topup", amount: cents });
    this.setPayg(user.id, true, undefined, at);
    return r.url;
  }

  /* ---------- what Stripe tells us ---------- */
  /* A Checkout, from the webhook or from asking Stripe. Each one is applied once, however often the news comes: its
     status leaves "open" in the same transaction that gives what it bought. */
  async applyCheckout(c: CheckoutInfo, failed = false) {
    const { store } = this.d;
    const row = store.checkout(c.id) ?? this.adopt(c);
    if (!row || row.status !== "open") return;
    if (c.status === "expired") { store.closeCheckout(c.id, "expired"); return; }
    if (c.status !== "complete") return;
    /* Cards, Alipay and WeChat Pay are paid at once; a payment still on its way (paymentStatus "unpaid") waits for
       checkout.session.async_payment_succeeded, or fails. */
    if (c.paymentStatus === "paid" || c.paymentStatus === "no_payment_required")
      store.closeCheckout(c.id, "complete", () => { this.credit(row); store.setPayment(c.id, c.paymentIntent); });
    else if (failed) store.closeCheckout(c.id, "failed");
  }
  /* A Checkout this database has no row for (started on another copy of it, or the row was lost): its metadata says
     whose it is (user), what it buys (kind), for how much (amount, in cents) and, for a semester pass, its last day (until). */
  private adopt(c: CheckoutInfo) {
    const { store } = this.d, uid = c.metadata.user, kind = c.metadata.kind, amount = Number(c.metadata.amount);
    if (!uid || !store.user(uid) || !kind) return undefined;
    const until = kind === "term" && YMD.test(c.metadata.until ?? "") ? c.metadata.until : null;
    store.addCheckout({ id: c.id, user_id: uid, card: kind, kind, amount: Number.isInteger(amount) && amount > 0 ? amount : null, plan: until });
    return store.checkout(c.id);
  }
  /* What a paid Checkout gives, by what it bought, inside the transaction that closes it. */
  private credit(row: CheckoutRow) {
    if (row.kind === "term") return this.creditTerm(row);
    if (row.kind === "topup") return this.creditTopUp(row);
    console.warn(`[billing] checkout ${row.id} of student ${row.user_id} was paid for "${row.kind ?? row.card}", which this server does not sell: nothing was given. Refund it in the Stripe Dashboard.`);
  }
  /* The pass runs to the end of the last day it was bought for (checkouts.plan), and this Checkout is the one that pays
     for it (term_checkout). A pass that already runs as long or longer (the same days paid twice, in a race or by a slow
     payment method; a pass given by hand) is not shortened and stays the student's: this payment does not take it over,
     so a refund of it later leaves that pass (takeBackTerm). */
  private creditTerm(row: CheckoutRow) {
    const { store } = this.d, day = row.plan;
    if (!day || !YMD.test(day)) { console.warn(`[billing] semester pass ${row.id} of student ${row.user_id} has no last day: nothing was given. Refund it in the Stripe Dashboard.`); return; }
    const until = termUntil(day, this.tz), had = store.billingState(row.user_id).term_until;
    if (had && Date.parse(had) >= Date.parse(until)) return;
    store.setBillingState(row.user_id, { term_until: until, term_checkout: row.id });
  }
  /* The amount the Checkout was made for (checkouts.amount, cents) is added to the balance, its line named by the
     Checkout. One adopted without a usable amount gives nothing. */
  private creditTopUp(row: CheckoutRow) {
    if (!isCents(row.amount)) { console.warn(`[billing] top up ${row.id} of student ${row.user_id} has no amount: nothing was added. Add it by hand or refund it in the Stripe Dashboard.`); return; }
    this.d.store.addMoney({ user_id: row.user_id, kind: "topup", cents: row.amount, ref: row.id });
  }

  /* Money given back for a payment (share: the part given back in all, 0 to 1): a refund made in the Stripe Dashboard, in
     full or in part, or a dispute lost. */
  async moneyBack(paymentIntent: string | null, share: number, what: string) {
    if (!paymentIntent) return;
    const { store } = this.d;
    let row = store.checkoutByPayment(paymentIntent);
    /* Paid, but this server never heard (the webhook was missed and the student did not come back): the Checkout is
       applied first, so what it gave is there to take back, and a later look at it gives nothing. */
    if (!row && this.payments) {
      const c = await this.payments.checkoutOfPayment(paymentIntent);
      if (c) { await this.applyCheckout(c); row = store.checkoutByPayment(paymentIntent); }
    }
    if (!row) { console.warn(`[billing] ${what} for payment ${paymentIntent}, which paid for nothing here`); return; }
    this.takeBack(row, share, what);
  }
  /* What a refund or a lost dispute takes back, by what the payment bought. `share` is all that has been given back so
     far, so the same news twice, or a part refund before a full one, is counted once. The share kept and what it takes
     back are one transaction, so a crash between them cannot take the same money back twice or not at all. */
  private takeBack(row: CheckoutRow, share: number, what: string, at = new Date()) {
    const { store } = this.d;
    store.atomic(() => {
      const before = store.checkout(row.id)?.returned ?? row.returned, all = Math.min(1, Math.max(before, share));
      store.setReturned(row.id, all);
      if (row.kind === "term") return this.takeBackTerm(row, all, what, at);
      if (row.kind === "topup") return this.takeBackTopUp(row, before, all, what);
      console.warn(`[billing] ${what}: checkout ${row.id} of student ${row.user_id} ("${row.kind ?? row.card}"), ${Math.round(all * 100)}% given back; nothing to take back here`);
    });
  }
  /* The money given back comes off the balance: the new part only (the share given back now less the share before),
     each cent counted once however the refunds were cut up. It is taken even when the student has spent it already:
     the balance then goes below 0, the only way it can, and the next lecture past the free time is refused until money
     is added. */
  private takeBackTopUp(row: CheckoutRow, before: number, all: number, what: string) {
    const { store } = this.d;
    if (!isCents(row.amount)) { console.warn(`[billing] ${what}: top up ${row.id} of student ${row.user_id} has no amount; nothing was taken back`); return; }
    const cents = Math.round(row.amount * all) - Math.round(row.amount * before);
    if (cents <= 0) return;
    store.addMoney({ user_id: row.user_id, kind: "refund", cents: -cents, ref: row.payment_intent, note: what });
    const left = store.balanceCents(row.user_id);
    if (left < 0) console.warn(`[billing] ${what}: top up ${row.id} of student ${row.user_id}: ${cents} cents taken back, more than was left; the balance is below 0 (${left} cents)`);
  }
  /* Given back in full (a part refund is taken as goodwill), the payment no longer pays for the student's pass. Only the
     pass this payment pays for (term_checkout) is touched, and only while it runs: one given by hand (no term_checkout)
     or paid for by another Checkout is left as it is. If another term Checkout of the student's is paid, not given back in
     full, and its last day is still ahead (the same days paid twice), the pass runs on to that day, paid for by that one;
     else it ends now. It is never moved later. */
  private takeBackTerm(row: CheckoutRow, share: number, what: string, at: Date) {
    const { store } = this.d, tz = this.tz, s = store.billingState(row.user_id);
    if (share < 0.999 || s.term_checkout !== row.id || !s.term_until || Date.parse(s.term_until) <= at.getTime()) return;
    const other = store.paidTerms(row.user_id)
      .filter(c => c.id !== row.id && c.returned < 0.999 && YMD.test(c.plan ?? ""))
      .map(c => ({ id: c.id, until: termUntil(c.plan!, tz) }))
      .filter(c => Date.parse(c.until) > at.getTime())
      .reduce<{ id: string; until: string } | null>((m, c) => !m || Date.parse(c.until) > Date.parse(m.until) ? c : m, null);
    if (other) {
      const until = Date.parse(other.until) < Date.parse(s.term_until) ? other.until : s.term_until;
      store.setBillingState(row.user_id, { term_until: until, term_checkout: other.id });
      console.warn(`[billing] ${what}: the semester pass of student ${row.user_id} is no longer paid for by checkout ${row.id}; checkout ${other.id} pays for it, until ${termLastDay(until, tz)}`);
      return;
    }
    store.setBillingState(row.user_id, { term_until: at.toISOString() });
    console.warn(`[billing] ${what}: the semester pass of student ${row.user_id} (checkout ${row.id}) ends now`);
  }

  async handle(e: PaymentEvent) {
    if (e.type.startsWith("checkout.session.")) return this.applyCheckout(readCheckout(e.object), e.type === "checkout.session.async_payment_failed");
    /* Sent for every refund, in full or in part, with all that has been given back so far. */
    if (e.type === "charge.refunded") { const ch = readCharge(e.object); return this.moneyBack(ch.paymentIntent, ch.amount > 0 ? ch.refunded / ch.amount : 0, "refund"); }
    if (e.type === "charge.dispute.closed") { const d = readDispute(e.object); if (d.status === "lost") return this.moneyBack(d.paymentIntent, 1, "dispute lost"); }
  }

  /* GET /home and GET /plans: the student's open Checkouts of the last day. Never fails: when Stripe cannot be reached,
     the student sees what the database has. */
  async refresh(userId: string, at = new Date()) {
    const pay = this.payments, { store } = this.d;
    if (!pay) return;
    /* The three newest: a student who opened Checkout several times and paid in none of them does not slow every page. */
    for (const c of store.openCheckouts(userId, new Date(at.getTime() - OPEN_CHECKOUT_MS).toISOString()).slice(-3)) {
      try { await this.applyCheckout(await pay.checkout(c.id)); }
      catch (e) { console.warn(`[billing] checking checkout ${c.id}: ${(e as Error).message}`); }
    }
  }
}
