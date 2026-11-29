/* The billing ledger: how a lecture's seconds are split between free time, promo time, prepaid money and debt (meter.ts),
   the week and month a lecture counts in (time.ts), and the usage and money tables that keep it (db.ts). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { carryInto, split } from "../src/meter";
import { monthKey, weekOf } from "../src/time";
import type { UsageRow } from "../src/db";
import { setup } from "./helpers";

const A = { plan: "payg", classFree: false, freeLeft: 0, bonusLeft: 0, capLeftCents: 11800, balanceCents: 10000, centsPerHour: 400 } as const;
test("split: free time first, then promo time, then the free plan owes the rest to next week", () => {
  assert.deepEqual(split(5400, { ...A, plan: "free", freeLeft: 3600, bonusLeft: 600 }), { covered: "free", free: 3600, bonus: 600, paid: 0, debt: 1200, cents: 0 });
});
test("split: pay as you go charges what is beyond free time, by the cent", () => {
  assert.deepEqual(split(5400, { ...A, freeLeft: 1800 }), { covered: "payg", free: 1800, bonus: 0, paid: 3600, debt: 0, cents: 400 });
});
test("split: the month's ceiling is reached inside a lecture: the rest of it costs nothing", () => {
  assert.deepEqual(split(7200, { ...A, capLeftCents: 200 }), { covered: "payg", free: 0, bonus: 0, paid: 7200, debt: 0, cents: 200 });
});
test("split: the balance runs out inside a lecture: it stops at 0 and the rest is owed to next week", () => {
  assert.deepEqual(split(7200, { ...A, balanceCents: 400 }), { covered: "payg", free: 0, bonus: 0, paid: 3600, debt: 3600, cents: 400 });
});
test("split: after the ceiling nothing is charged, even with no balance", () => {
  assert.equal(split(3600, { ...A, capLeftCents: 0, balanceCents: 0 }).cents, 0);
});
test("split: a class-free course and the semester pass use nothing", () => {
  assert.deepEqual(split(5400, { ...A, classFree: true }), { covered: "class", free: 0, bonus: 0, paid: 0, debt: 0, cents: 0 });
  assert.equal(split(5400, { ...A, plan: "term" }).covered, "term");
});
test("carryInto: what is owed comes off the next weeks until it is paid back", () => {
  const debts = [{ week: "2026-11-02", seconds: 9000 }];
  assert.equal(carryInto("2026-11-09", debts, 5400), 9000);
  assert.equal(carryInto("2026-11-16", debts, 5400), 3600);
  assert.equal(carryInto("2026-11-23", debts, 5400), 0);
});
test("weekOf and monthKey in Hong Kong time: Sunday 23:50 is the old week, Monday 00:10 the new one", () => {
  assert.equal(weekOf(new Date("2026-11-29T15:50:00Z"), "Asia/Hong_Kong"), "2026-11-23");
  assert.equal(weekOf(new Date("2026-11-29T16:10:00Z"), "Asia/Hong_Kong"), "2026-11-30");
  assert.equal(monthKey(new Date("2026-11-30T16:10:00Z"), "Asia/Hong_Kong"), "2026-12");
});

const usageRow = (userId: string, lectureId: string, o: Partial<UsageRow> = {}): UsageRow => ({
  lecture_id: lectureId, user_id: userId, course_id: "c1", media_at: "2026-11-25T02:00:00.000Z", week: "2026-11-23", month: "2026-11",
  seconds: 3600, free_seconds: 0, bonus_seconds: 0, debt_seconds: 0, paid_seconds: 3600, covered: "payg", amount_cents: 400, updated_at: "2026-11-25T03:00:00.000Z", ...o });

test("Store: putUsage replaces the lecture's row and its charge; dropUsage takes both away; the balance follows", t => {
  const s = setup(); t.after(() => s.close());
  const uid = s.store.userByCode("CODE-A")!.id;
  s.store.addMoney({ user_id: uid, kind: "topup", cents: 1000, ref: "pi_1" });
  s.store.putUsage(usageRow(uid, "L1", { amount_cents: 400 }));
  assert.equal(s.store.balanceCents(uid), 600);
  s.store.putUsage(usageRow(uid, "L1", { amount_cents: 300, seconds: 2700, paid_seconds: 2700 }));
  assert.equal(s.store.balanceCents(uid), 700);
  assert.equal(s.store.usage("L1")!.amount_cents, 300);
  const lectureRows = () => (s.store.db.prepare("SELECT cents FROM money WHERE kind = 'lecture' AND ref = 'L1'").all().map(r => Number(r.cents)));
  assert.deepEqual(lectureRows(), [-300]);
  s.store.putUsage(usageRow(uid, "L1", { amount_cents: 0, covered: "free", free_seconds: 3600, paid_seconds: 0 }));   // nothing to charge any more: no row at all
  assert.equal(lectureRows().length, 0);
  s.store.putUsage(usageRow(uid, "L1", { amount_cents: 300 }));
  s.store.dropUsage("L1");
  assert.equal(s.store.balanceCents(uid), 1000);
  assert.equal(s.store.usage("L1"), undefined);
  assert.equal(lectureRows().length, 0);
});

test("Store: atomic is one transaction that the Store's own transactions join; a failure anywhere in it undoes all of it", t => {
  const s = setup(); t.after(() => s.close());
  const uid = s.store.userByCode("CODE-A")!.id;
  /* A ledger read and the lecture's row written from it, as Billing.counted does: putUsage's own transaction joins it. */
  s.store.atomic(() => {
    s.store.addMoney({ user_id: uid, kind: "topup", cents: 1000, ref: "cs_1" });
    s.store.putUsage(usageRow(uid, "L1", { amount_cents: s.store.balanceCents(uid) >= 400 ? 400 : 0 }));
  });
  assert.deepEqual([s.store.balanceCents(uid), s.store.usage("L1")!.amount_cents], [600, 400]);
  /* Fails after an inner transaction finished: nothing of it is kept, and the Store works on (no transaction left open). */
  assert.throws(() => s.store.atomic(() => {
    s.store.putUsage(usageRow(uid, "L2", { amount_cents: 100 }));
    s.store.addMoney({ user_id: uid, kind: "refund", cents: -1000, ref: "pi_1" });
    throw new Error("stop");
  }), /stop/);
  assert.deepEqual([s.store.balanceCents(uid), s.store.usage("L2")], [600, undefined]);
  /* An inner transaction that fails and is caught inside undoes only its own part. */
  s.store.addCheckout({ id: "cs_x", user_id: uid, card: "topup", kind: "topup", amount: 700 });
  s.store.atomic(() => {
    s.store.addMoney({ user_id: uid, kind: "adjust", cents: 50, ref: null });
    assert.throws(() => s.store.closeCheckout("cs_x", "complete", () => { s.store.addMoney({ user_id: uid, kind: "topup", cents: 700, ref: "cs_x" }); throw new Error("inner"); }), /inner/);
  });
  assert.deepEqual([s.store.balanceCents(uid), s.store.checkout("cs_x")!.status], [650, "open"]);
  s.store.putUsage(usageRow(uid, "L3", { amount_cents: 0, covered: "free", free_seconds: 3600, paid_seconds: 0 }));
  assert.equal(s.store.usage("L3")!.covered, "free");
});

test("Store: usage by week and month, and what is owed from earlier weeks", t => {
  const s = setup(); t.after(() => s.close());
  const uid = s.store.userByCode("CODE-A")!.id, other = s.store.userByCode("CODE-B")!.id;
  s.store.putUsage(usageRow(uid, "L1", { week: "2026-11-02", debt_seconds: 1000 }));
  s.store.putUsage(usageRow(uid, "L2", { week: "2026-11-02", debt_seconds: 500 }));
  s.store.putUsage(usageRow(uid, "L3", { week: "2026-11-09", debt_seconds: 0 }));
  s.store.putUsage(usageRow(uid, "L4", { week: "2026-11-23", month: "2026-12", debt_seconds: 200 }));
  s.store.putUsage(usageRow(other, "L5", { week: "2026-11-02", debt_seconds: 700 }));
  assert.deepEqual(s.store.debtsBefore(uid, "2026-11-23"), [{ week: "2026-11-02", seconds: 1500 }]);
  assert.deepEqual(s.store.usageInWeek(uid, "2026-11-02").map(u => u.lecture_id).sort(), ["L1", "L2"]);
  assert.deepEqual(s.store.usageInMonth(uid, "2026-12").map(u => u.lecture_id), ["L4"]);
});

test("Store: bonus counts once per source; billing state starts empty and is upserted", t => {
  const s = setup(); t.after(() => s.close());
  const uid = s.store.userByCode("CODE-A")!.id;
  assert.equal(s.store.addBonus(uid, 3600, "promo:X"), true);
  assert.equal(s.store.addBonus(uid, 3600, "promo:X"), false);
  assert.equal(s.store.addBonus(uid, 1800, "referral:Y"), true);
  assert.equal(s.store.bonusTotal(uid), 5400);
  assert.equal(s.store.billingState(uid).payg_on, 0);
  assert.equal(s.store.db.prepare("SELECT COUNT(*) AS n FROM billing_state").get()!.n, 0);   // reading writes nothing
  s.store.setBillingState(uid, { payg_on: 1, payg_since: "2026-11-25" });
  s.store.setBillingState(uid, { referral_code: "ABC" });
  assert.deepEqual([s.store.billingState(uid).payg_on, s.store.billingState(uid).payg_since, s.store.billingState(uid).referral_code], [1, "2026-11-25", "ABC"]);
});

test("Store: inProgress lists lectures being made that usage does not count yet", t => {
  const s = setup(); t.after(() => s.close());
  const uid = s.store.userByCode("CODE-A")!.id;
  const course = s.store.createCourse(uid, "c1", "CS1", "Intro", null);
  const make = (id: string, source: "record" | "slides", status: string, file: string | null = null) => {
    s.store.createLecture({ id, user_id: uid, course_id: course.id, title: id, language: "en", source });
    s.store.db.prepare("UPDATE lectures SET status = ?, recording_file = ? WHERE id = ?").run(status, file, id);
  };
  make("rec", "record", "recording"); make("proc", "record", "processing"); make("done", "record", "ready");
  make("slidesOnly", "slides", "processing"); make("slidesAndAudio", "slides", "processing", "a.m4a"); make("counted", "record", "processing");
  s.store.putUsage(usageRow(uid, "counted"));
  assert.deepEqual(s.store.inProgress(uid).map(l => l.id).sort(), ["proc", "rec", "slidesAndAudio"]);
  s.store.setMediaAt("rec", "2026-11-25T00:00:00.000Z");
  assert.equal(s.store.db.prepare("SELECT media_at FROM lectures WHERE id = 'rec'").get()!.media_at, "2026-11-25T00:00:00.000Z");
});
