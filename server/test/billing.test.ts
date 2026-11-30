/* Billing by weekly free time (2026-11-29, docs/superpowers/specs/2026-11-29-billing-design.md) with plans.json as
   committed: GET /home billing, what a lecture uses and in which week, what is refused (402 and 429 with a reason),
   GET /plans, how long recordings are kept, and plans.json itself. Buying the semester pass and topping up the balance
   for pay as you go are tested here against StubPayments (the real Stripe client against a fake Stripe:
   stripe-flow.test.ts). Time is moved by changing lectures.created_at / media_at in the database and by passing `at` to
   Billing. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ErrorReplySchema, HomeSchema, PlansSchema, UrlReplySchema } from "../src/shapes";
import type { CheckoutInfo } from "../src/pay/stripe";
import type { UsageRow } from "../src/db";
import { HttpError } from "../src/http/errors";
import { addDays, sweepAudio } from "../src/audio";
import { localDate, monthOf, shortDate, startOfDay, weekOf } from "../src/time";
import { money, readPlans, semesterOf, symbol, termEndsOn } from "../src/plans";
import { termLastDay, termUntil } from "../src/billing";
import { SERVER_DIR, loadConfig } from "../src/config";
import { chunkForm, fakeChunk, fileForm, anotherRecording, liveLecture, readyLecture, setup, uploadedLecture, StubMedia, type TestServer } from "./helpers";

const DAY = 86400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const isError = (r: { body: unknown }) => ErrorReplySchema.parse(r.body);
const home = async (s: TestServer, token: string) => HomeSchema.parse((await s.call("GET", "/home", { token })).body);
const billing = async (s: TestServer, token: string) => (await home(s, token)).billing!;
const plansOf = async (s: TestServer, token: string) => PlansSchema.parse((await s.call("GET", "/plans", { token })).body);
const uid = (s: TestServer, code = "CODE-A") => s.store.userByCode(code)!.id;
const today = (s: TestServer, at = new Date()) => localDate(at, s.config.timezone);
const monday = (s: TestServer, at = new Date()) => weekOf(at, s.config.timezone);
const nextMonday = (s: TestServer, at = new Date()) => addDays(monday(s, at), 7);
/* The length of the next recordings (the stub media reads every file as this long). */
const lasting = (s: TestServer, seconds: number) => { (s.media as StubMedia).duration = seconds; };
const course = async (s: TestServer, token: string, code = "ECON 1001") => (await s.call("POST", "/courses", { token, json: { code, name: "" } })).body.id as string;
const add = (s: TestServer, token: string, courseId: string, source: string) => s.call("POST", "/lectures", { token, json: { courseId, title: "New", language: "en", source } });

test("GET /home billing: the free plan's numbers before anything is recorded", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), h = await home(s, token);
  assert.deepEqual(h.billing, {
    plan: "free", currency: "HK$",
    free: { weeklySeconds: 5400, leftSeconds: 5400, bonusSeconds: 0, resetsOn: nextMonday(s) },
    paid: { weeklySeconds: 54000, usedSeconds: 0 },
    payg: { ratePerHour: 4, monthlyCap: 118, monthSeconds: 0, monthAmount: 0, billOn: addDays(monthOf(new Date(), s.config.timezone).next, -1),
      method: null, cardLast4: "", balance: 0, topUpOptions: [50, 118, 236] },
    term: { price: 398, endsOn: termEndsOn(s.config.plans, today(s)) },
    classReaders: 5, classFree: [], promo: { applied: null, bonusSeconds: 10800 },
    referral: { code: h.billing!.referral!.code, signups: 0, paid: 0, earned: 0, sharePct: 0, bonusSecondsPerSignup: 3600 }
  });
  /* The day the free time comes back is a Monday, after today. */
  assert.equal(new Date(h.billing!.free.resetsOn + "T00:00:00Z").getUTCDay(), 1);
  assert.ok(h.billing!.free.resetsOn > today(s));
  /* A promo code used at sign-up shows as applied. */
  s.store.setBillingState(uid(s), { promo_used: "JASP27" });
  assert.equal((await billing(s, token)).promo.applied, "JASP27");
});

test("free time: a 60-minute upload leaves 30 minutes; a second lecture is still allowed and owes the rest to next week", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s);
  lasting(s, 3600);
  const first = await readyLecture(s, token);
  assert.deepEqual({ ...s.store.usage(first)! }, { ...s.store.usage(first)!, user_id: me, week: monday(s), month: today(s).slice(0, 7), seconds: 3600, free_seconds: 3600,
    bonus_seconds: 0, debt_seconds: 0, paid_seconds: 0, covered: "free", amount_cents: 0 });
  assert.equal((await billing(s, token)).free.leftSeconds, 1800);
  assert.equal((await billing(s, token)).paid.usedSeconds, 3600);

  const second = await readyLecture(s, token, { courseId: s.store.lecture(first)!.course_id });
  const u = s.store.usage(second)!;
  assert.deepEqual([u.seconds, u.free_seconds, u.debt_seconds, u.covered], [3600, 1800, 1800, "free"]);
  assert.equal((await billing(s, token)).free.leftSeconds, 0);
  /* Counted again (the length is read again after the audio is converted): the same split, not a second share of the week. */
  s.billing.counted(second);
  assert.deepEqual([s.store.usage(second)!.free_seconds, s.store.usage(second)!.debt_seconds], [1800, 1800]);
  assert.equal(s.store.balanceCents(me), 0);
});

test("free time used up: POST /lectures is 402 free_quota for record, tab, upload and link; slides alone still works", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn();
  lasting(s, 5400);
  const courseId = s.store.lecture(await readyLecture(s, token))!.course_id;
  assert.equal((await billing(s, token)).free.leftSeconds, 0);
  for (const source of ["record", "tab", "upload", "link"]) {
    const r = await add(s, token, courseId, source);
    assert.equal(r.status, 402, source);
    const e = isError(r);
    assert.equal(e.reason, "free_quota", source);
    assert.ok(e.message.includes(shortDate(nextMonday(s))), e.message);
  }
  assert.equal(isError(await add(s, token, courseId, "upload")).message,
    `You have used this week's free recording time. It is back on Monday ${shortDate(nextMonday(s))}. Until then you can still make a study pack from the slides alone, or see the plans in Settings.`);
  assert.equal((await add(s, token, courseId, "slides")).status, 200);
});

test("what is owed comes off next week's free time", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s);
  lasting(s, 7200);
  const id = await readyLecture(s, token);
  /* As if its file had arrived last week: 1.5 hours free, half an hour owed. */
  s.store.setMediaAt(id, ago(7)); s.billing.counted(id);
  const u = s.store.usage(id)!;
  assert.deepEqual([u.week, u.free_seconds, u.debt_seconds], [addDays(monday(s), -7), 5400, 1800]);
  assert.equal((await billing(s, token)).free.leftSeconds, 3600);
  /* Paid back in one week: the week after starts full. */
  assert.equal(s.billing.view(me, new Date(Date.now() + 7 * DAY)).free.leftSeconds, 5400);
});

test("owed past a whole week's free time: the refusal and resetsOn name the Monday the free time is really back", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const ann = await s.signIn(), me = uid(s), ben = await s.signIn("CODE-B"), benId = uid(s, "CODE-B");
  const back = addDays(monday(s), 14);   // next week's free time all goes to what is owed
  /* A 3-hour lecture: 1.5 hours free, 1.5 hours owed. */
  lasting(s, 10800);
  const id = await readyLecture(s, ann);
  assert.deepEqual([s.store.usage(id)!.free_seconds, s.store.usage(id)!.debt_seconds], [5400, 5400]);
  assert.equal((await billing(s, ann)).free.resetsOn, back);
  const r = await add(s, ann, s.store.lecture(id)!.course_id, "upload");
  assert.equal(r.status, 402); assert.equal(isError(r).reason, "free_quota");
  assert.ok(isError(r).message.includes(`back on Monday ${shortDate(back)}.`), isError(r).message);
  /* Next week: nothing free yet, and the same Monday. The week after: full again. */
  const nextWeek = s.billing.view(me, new Date(Date.now() + 7 * DAY));
  assert.deepEqual([nextWeek.free.leftSeconds, nextWeek.free.resetsOn], [0, back]);
  assert.equal(s.billing.view(me, new Date(Date.now() + 14 * DAY)).free.leftSeconds, 5400);

  /* Pay as you go with an empty balance, the time owed by a recording still in progress: the same Monday. */
  s.store.setBillingState(benId, { payg_on: 1 });
  const live = (await add(s, ben, await course(s, ben), "record")).body.id as string;
  s.store.setLiveAudio(live, 10800);
  assert.equal((await billing(s, ben)).free.resetsOn, back);
  const e = await add(s, ben, s.store.lecture(live)!.course_id, "upload");
  assert.equal(e.status, 402); assert.equal(isError(e).reason, "balance_empty");
  assert.ok(isError(e).message.includes(`wait until Monday ${shortDate(back)},`), isError(e).message);
});

test("a lecture that fails stops counting, and counts once again after Try again", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn();
  const id = await uploadedLecture(s, token);
  s.stt.error = new Error("elevenlabs replied 500: busy");
  await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 600 } }); await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "failed");
  assert.equal(s.store.usage(id), undefined);
  assert.equal((await billing(s, token)).free.leftSeconds, 5400);
  s.stt.error = null;
  assert.equal((await s.call("POST", `/lectures/${id}/retry`, { token })).status, 200);
  await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "ready");
  assert.equal(s.store.usage(id)!.seconds, 600);
  assert.equal((await billing(s, token)).free.leftSeconds, 4800);
});

test("a deleted lecture still counts this week", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn();
  const id = await readyLecture(s, token);
  assert.equal((await s.call("DELETE", `/lectures/${id}`, { token })).status, 204);
  assert.equal(s.store.lecture(id), undefined);
  assert.equal(s.store.usage(id)!.seconds, 600);
  assert.equal((await billing(s, token)).free.leftSeconds, 4800);
});

test("a live lecture started Sunday 23:50 counts in that week even when its notes are written on Monday", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s), id = await liveLecture(s, token);
  const sunday = new Date(startOfDay(monday(s), s.config.timezone).getTime() - 10 * 60_000);   // last Sunday, 23:50 in Hong Kong
  s.store.db.prepare("UPDATE lectures SET created_at = ? WHERE id = ?").run(sunday.toISOString(), id);
  assert.equal((await s.call("POST", `/lectures/${id}/chunks`, { token, body: chunkForm(fakeChunk(600), 0) })).status, 200);
  await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 600 } }); await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "ready");
  assert.equal(s.store.usage(id)!.week, addDays(monday(s), -7));
  assert.equal((await billing(s, token)).free.leftSeconds, 5400, "this week is untouched");
  assert.equal(s.billing.view(me, sunday).free.leftSeconds, 4800, "it used that week's free time");
});

test("an upload counts in the week its file arrived, not the week the lecture was made", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn();
  const lec = (await add(s, token, await course(s, token), "upload")).body;
  s.store.db.prepare("UPDATE lectures SET created_at = ? WHERE id = ?").run(ago(10), lec.id);
  assert.equal((await s.call("POST", `/lectures/${lec.id}/recording`, { token, body: fileForm(anotherRecording(), "lecture.mp3") })).status, 204);
  assert.ok(Math.abs(Date.parse(s.store.lecture(lec.id)!.media_at!) - Date.now()) < 60_000);
  await s.call("POST", `/lectures/${lec.id}/finish`, { token, json: { duration: 600 } }); await s.pipeline.idle();
  assert.equal(s.store.usage(lec.id)!.week, monday(s));
  assert.equal((await billing(s, token)).free.leftSeconds, 4800);
});

test("an empty lecture made earlier is checked again when its file arrives (402 free_quota)", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), courseId = await course(s, token);
  /* Made while there was free time left, sent after it ran out. */
  const upload = (await add(s, token, courseId, "upload")).body.id as string, link = (await add(s, token, courseId, "link")).body.id as string;
  lasting(s, 5400);
  await readyLecture(s, token, { courseId });
  const r = await s.call("POST", `/lectures/${upload}/recording`, { token, body: fileForm(anotherRecording(), "lecture.mp3") });
  assert.equal(r.status, 402); assert.equal(isError(r).reason, "free_quota");
  assert.deepEqual([s.store.lecture(upload)!.status, s.store.lecture(upload)!.recording_file, s.store.lecture(upload)!.media_at], ["recording", null, null]);
  assert.equal(s.files.exists(upload, "recording"), false);
  const l = await s.call("POST", `/lectures/${link}/link`, { token, json: { url: "https://www.youtube.com/watch?v=lecture9" } });
  assert.equal(l.status, 402); assert.equal(isError(l).reason, "free_quota");
  assert.equal(s.store.lecture(link)!.link, null);
});

test("a lecture in progress counts for the check: two live lectures at once cannot both use the last minutes", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn();
  lasting(s, 5000);
  const courseId = s.store.lecture(await readyLecture(s, token))!.course_id;
  assert.equal((await billing(s, token)).free.leftSeconds, 400);
  const first = (await add(s, token, courseId, "record")).body.id as string;
  assert.equal((await s.call("POST", `/lectures/${first}/chunks`, { token, body: chunkForm(fakeChunk(600), 0) })).status, 200);
  assert.equal(s.store.lecture(first)!.live_audio, 600);
  assert.equal((await billing(s, token)).free.leftSeconds, 0, "the recording in progress counts");
  const second = await add(s, token, courseId, "record");
  assert.equal(second.status, 402); assert.equal(isError(second).reason, "free_quota");
  /* An upload finished but not measured yet counts by the length the browser gave. */
  const t2 = await s.signIn("CODE-B"), c2 = await course(s, t2);
  await readyLecture(s, t2, { courseId: c2 });
  const up = await uploadedLecture(s, t2);
  assert.equal(s.store.startProcessing(up, ["recording"], 900), true);   // not queued: as just before the pipeline reads its length
  assert.equal((await billing(s, t2)).free.leftSeconds, 0);
  assert.equal((await add(s, t2, c2, "upload")).status, 402);
});

test("an upload counts for the check from when its file arrives: two long uploads on the last minutes of free time, the second is refused", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), courseId = await course(s, token);
  lasting(s, 4800);
  await readyLecture(s, token, { courseId });
  assert.equal((await billing(s, token)).free.leftSeconds, 600);
  /* Both made while 10 minutes were left; each file is an hour long. The first arrives, and is not finished yet. */
  lasting(s, 3600);
  const first = (await add(s, token, courseId, "upload")).body.id as string, second = (await add(s, token, courseId, "upload")).body.id as string;
  assert.equal((await s.call("POST", `/lectures/${first}/recording`, { token, body: fileForm(anotherRecording(), "a.mp3") })).status, 204);
  assert.equal(s.store.lecture(first)!.client_duration, 3600, "the length read when the file arrived");
  assert.equal((await billing(s, token)).free.leftSeconds, 0, "the upload in progress counts");
  const r = await s.call("POST", `/lectures/${second}/recording`, { token, body: fileForm(anotherRecording(), "b.mp3") });
  assert.equal(r.status, 402); assert.equal(isError(r).reason, "free_quota");
  /* The same lecture's own file sent again is not counted twice against itself. */
  assert.equal((await s.call("POST", `/lectures/${first}/recording`, { token, body: fileForm(anotherRecording(), "a2.mp3") })).status, 204);
});

test("a saved copy of shared notes and a slides-only study pack use no time; adding a recording to the pack does", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const ann = await s.signIn(), ben = await s.signIn("CODE-B");
  const theirs = await readyLecture(s, ben);
  const link = (await s.call("POST", `/lectures/${theirs}/share`, { token: ben })).body.url as string;
  const copy = await s.call("POST", `/shared/${link.split("#/s/")[1]}/save`, { token: ann });
  assert.equal(copy.status, 200, copy.text);
  assert.equal(s.store.usage(copy.body.id), undefined);

  const pack = (await add(s, ann, await course(s, ann), "slides")).body.id as string;
  assert.equal((await s.call("POST", `/lectures/${pack}/slides`, { token: ann, body: fileForm("%PDF-1.4 fake", "slides.pdf") })).status, 204);
  await s.call("POST", `/lectures/${pack}/finish`, { token: ann, json: {} }); await s.pipeline.idle();
  assert.equal(s.store.lecture(pack)!.status, "ready");
  assert.equal(s.store.usage(pack), undefined);
  assert.equal((await billing(s, ann)).free.leftSeconds, 5400);

  assert.equal((await s.call("POST", `/lectures/${pack}/recording`, { token: ann, body: fileForm(anotherRecording(), "lecture.mp3") })).status, 204);
  await s.pipeline.idle();
  assert.equal(s.store.lecture(pack)!.source, "upload");
  assert.equal(s.store.usage(pack)!.seconds, 600);
  assert.equal((await billing(s, ann)).free.leftSeconds, 4800);

  /* Slides matched to the notes of a lecture from before this billing (it has no usage row) are not a recording in progress. */
  const old = await readyLecture(s, ann);
  s.store.dropUsage(old);
  let open!: () => void; s.notes.gate = new Promise(r => { open = r; });
  assert.equal((await s.call("POST", `/lectures/${old}/slides`, { token: ann, body: fileForm("%PDF-1.4 fake", "slides.pdf") })).status, 204);
  assert.deepEqual([s.store.lecture(old)!.status, s.store.lecture(old)!.refile], ["processing", 1]);
  assert.equal((await billing(s, ann)).free.leftSeconds, 4800);
  s.notes.gate = null; open(); await s.pipeline.idle();
});

test("a lecture that reused another student's transcript (dedupe, reused_from) counts as its own recording", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const ann = await s.signIn(), ben = await s.signIn("CODE-B"), bytes = anotherRecording();
  const a = await uploadedLecture(s, ann, { bytes });
  await s.call("POST", `/lectures/${a}/finish`, { token: ann, json: { duration: 600 } }); await s.pipeline.idle();
  const b = await uploadedLecture(s, ben, { bytes });
  await s.call("POST", `/lectures/${b}/finish`, { token: ben, json: { duration: 600 } }); await s.pipeline.idle();
  assert.equal(s.store.lecture(b)!.reused_from, a);
  assert.deepEqual([s.store.usage(b)!.user_id, s.store.usage(b)!.seconds], [uid(s, "CODE-B"), 600]);
  assert.equal((await billing(s, ben)).free.leftSeconds, 4800);
});

test("promo time is used after the week's free time and is not reset on Monday", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s);
  s.store.addBonus(me, 3600, "promo:WELCOME");
  let b = await billing(s, token);
  assert.deepEqual([b.free.leftSeconds, b.free.bonusSeconds], [9000, 3600]);
  lasting(s, 7200);
  const id = await readyLecture(s, token);
  const u = s.store.usage(id)!;
  assert.deepEqual([u.free_seconds, u.bonus_seconds, u.debt_seconds], [5400, 1800, 0]);
  b = await billing(s, token);
  assert.deepEqual([b.free.leftSeconds, b.free.bonusSeconds], [1800, 1800]);
  /* Next week: the weekly time is full again, and what is left of the promo time is still there. */
  const next = s.billing.view(me, new Date(Date.now() + 7 * DAY));
  assert.deepEqual([next.free.leftSeconds, next.free.bonusSeconds], [7200, 1800]);
});

test("paid plans stop at 15 hours a week: 429 weekly_cap", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const ann = await s.signIn(), me = uid(s), ben = await s.signIn("CODE-B"), benId = uid(s, "CODE-B");
  const until = addDays(today(s), 60);
  s.store.setBillingState(me, { term_until: termUntil(until, s.config.timezone) });
  lasting(s, 54000);
  const id = await readyLecture(s, ann);
  assert.deepEqual([s.store.usage(id)!.covered, s.store.usage(id)!.free_seconds, s.store.usage(id)!.amount_cents], ["term", 0, 0]);
  let b = await billing(s, ann);
  assert.deepEqual([b.plan, b.paid.usedSeconds, b.free.leftSeconds, b.term.endsOn], ["term", 54000, 5400, until]);
  const r = await add(s, ann, s.store.lecture(id)!.course_id, "upload");
  assert.equal(r.status, 429);
  assert.equal(isError(r).reason, "weekly_cap");
  assert.equal(isError(r).message, `You have recorded the 15 hours a week that paid plans allow. Recording is back on Monday ${shortDate(nextMonday(s))}. Until then you can still make a study pack from the slides alone.`);
  assert.equal((await add(s, ann, s.store.lecture(id)!.course_id, "slides")).status, 200);

  /* Pay as you go: the free time first, then the balance; the same 15 hours. */
  s.store.setBillingState(benId, { payg_on: 1, payg_since: new Date().toISOString() });
  s.store.addMoney({ user_id: benId, kind: "topup", cents: 10000, ref: "cs_test" });
  const paid = await readyLecture(s, ben);
  const u = s.store.usage(paid)!;
  assert.deepEqual([u.covered, u.free_seconds, u.paid_seconds, u.amount_cents], ["payg", 5400, 48600, 5400]);
  b = await billing(s, ben);
  assert.deepEqual([b.plan, b.payg.method, b.payg.balance, b.payg.monthSeconds, b.payg.monthAmount, b.paid.usedSeconds], ["payg", "balance", 46, 48600, 54, 54000]);
  const capped = await add(s, ben, s.store.lecture(paid)!.course_id, "record");
  assert.equal(capped.status, 429); assert.equal(isError(capped).reason, "weekly_cap");
  /* The term over: back on the free plan, whose free time this week is untouched. */
  s.store.setBillingState(me, { term_until: ago(0.001) });
  assert.equal((await billing(s, ann)).plan, "free");
  assert.equal((await add(s, ann, s.store.lecture(id)!.course_id, "upload")).status, 200);
});

test("no more monthly lecture count, daily live minutes or monthly review packs", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn();
  lasting(s, 60);
  const first = await readyLecture(s, token), courseId = s.store.lecture(first)!.course_id;
  for (let i = 0; i < 4; i++) await readyLecture(s, token, { courseId, title: "L" + i });
  assert.equal((await add(s, token, courseId, "upload")).status, 200, "a sixth lecture this month");
  /* 100 minutes of live recording today. */
  const live = (await add(s, token, courseId, "record")).body.id as string;
  s.store.db.prepare("UPDATE lectures SET status = 'ready', duration = 6000 WHERE id = ?").run(live);
  const h = await home(s, token);
  assert.deepEqual(h.usage, { minutesToday: 100, minutesLimit: 1440, audioDays: 30 });
  assert.equal((await add(s, token, courseId, "record")).status, 200, "live recording after 100 minutes today");
  /* Two review packs this month. */
  const other = s.store.lecture(await readyLecture(s, token))!.course_id;
  assert.equal((await s.call("POST", `/courses/${courseId}/review-pack`, { token })).status, 200);
  assert.equal((await s.call("POST", `/courses/${other}/review-pack`, { token })).status, 200);
  await s.packs.idle();
});

/* A day the committed plans.json has semester ends for, whatever the date of the test run: the plans tests look at
   GET /plans as of this moment. Semesters end 2026-12-23, 2027-05-28 and 2027-12-22. */
const AT = new Date("2026-11-24T04:00:00Z");
test("GET /plans: the Semester pass card shows its end date and price, two cards, Free and Semester pass", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s);
  const plans = (at: Date) => PlansSchema.parse(s.billing.plans(me, at));
  const term = (day: string) => ({ id: "term", name: "Semester pass", priceText: `HK$398 until ${day}`, features: [
    `Every class until ${day}, without using free time`, "Up to 15 hours of recording a week", "Recordings kept for good while it runs",
    "Pay once by card, Alipay or WeChat Pay. Does not renew."] });
  const free = { id: "free", name: "Free", priceText: "Free", features: ["1.5 hours of recording a week, back to full every Monday",
    "Then pay as you go: HK$4 an hour, at most HK$118 a month", "Recordings kept for 30 days"] };
  assert.deepEqual(plans(AT), { current: "free", plans: [free, term("23 Dec 2026")] });
  /* Bought within 28 days of a semester's end: the next one. */
  assert.deepEqual(plans(new Date("2026-12-02T04:00:00Z")).plans[1], term("28 May 2027"));
  /* No semester end left: the card has no date and no price date. */
  const none = plans(new Date("2027-12-01T04:00:00Z")).plans[1];
  assert.equal(none.priceText, "HK$398"); assert.equal(none.features![0], "Every class until the end of the semester, without using free time");
  /* On the pass: it is "Your plan", until the student's own last day. */
  const until = addDays(today(s), 45);
  s.store.setBillingState(me, { term_until: termUntil(until, s.config.timezone) });
  assert.deepEqual(plans(new Date()), { current: "term", plans: [free, term(shortDate(until, true))] });
  assert.equal((await plansOf(s, token)).current, "term");
  /* Pay as you go is still the free card. */
  s.store.setBillingState(me, { term_until: null, payg_on: 1 });
  assert.equal((await plansOf(s, token)).current, "free");

  /* Nothing else is a plan. */
  const choose = (planId: unknown) => s.call("POST", "/checkout", { token, json: { planId } });
  for (const id of ["free", "plus-month", "payg"]) assert.equal((await choose(id)).status, 404, id);
  assert.equal((await s.call("POST", "/checkout", { token, json: {} })).status, 400);
  assert.equal(s.payments.requests.length, 0);
});

/* ---------- the semester pass ---------- */
const ORIGIN = "https://app.example.com";
/* A server whose plans.json has semester ends that are 60 and 200 days away, whatever day the tests run. */
function withTerm(t: { after: (fn: () => unknown) => void }, o: { ends?: string[] } = {}) {
  const s = setup({ realPlans: true, plans: p => { const d = localDate(new Date(), "Asia/Hong_Kong"); p.term.ends = o.ends ?? [addDays(d, 60), addDays(d, 200)]; } });
  t.after(() => s.close());
  return s;
}
const buy = (s: TestServer, token: string) => s.call("POST", "/checkout", { token, json: { planId: "term" }, headers: { Origin: ORIGIN } });
/* The student pays and Stripe's webhook says so. */
async function payFor(s: TestServer, cs: string) {
  const info = s.payments.pay(cs);
  const { payload, signature } = s.payments.signed("checkout.session.completed", { id: cs, object: "checkout.session", status: "complete", payment_status: "paid", payment_intent: info.paymentIntent, metadata: info.metadata });
  const r = await s.call("POST", "/stripe/webhook", { body: payload, headers: { "Content-Type": "application/json", "Stripe-Signature": signature } });
  assert.equal(r.status, 200);
  return info as CheckoutInfo;
}
const webhook = async (s: TestServer, type: string, object: unknown) => {
  const { payload, signature } = s.payments.signed(type, object);
  return s.call("POST", "/stripe/webhook", { body: payload, headers: { "Content-Type": "application/json", "Stripe-Signature": signature } });
};

test("semester pass: POST /checkout term opens a Checkout for HK$398 until the semester's last day, and comes back to #/settings", async t => {
  const s = withTerm(t), token = await s.signIn(), me = uid(s), last = s.config.plans.term.ends[0];
  const r = await buy(s, token);
  assert.equal(r.status, 200); assert.deepEqual(r.body, { url: "https://checkout.stripe.test/cs_test_1" });
  assert.deepEqual(s.payments.requests, [{
    productName: `Halfold semester pass, until ${shortDate(last, true)}`, currency: "hkd", amount: 39800,
    successUrl: ORIGIN + "/#/settings", cancelUrl: ORIGIN + "/#/settings", userId: me, email: null,
    metadata: { user: me, kind: "term", until: last, amount: "39800" }
  }]);
  const row = s.store.checkout("cs_test_1")!;
  assert.deepEqual([row.card, row.kind, row.amount, row.plan, row.status, row.user_id], ["term", "term", 39800, last, "open", me]);
  /* A price changed in plans.json afterwards does not change what was bought. */
  s.config.plans.term.price = 500;
  assert.equal(s.store.checkout("cs_test_1")!.amount, 39800);
});

test("semester pass: paid (webhook, or asking Stripe when the student comes back) once; billing.plan is term until that day", async t => {
  const s = withTerm(t), ann = await s.signIn(), me = uid(s), ben = await s.signIn("CODE-B"), benId = uid(s, "CODE-B"), last = s.config.plans.term.ends[0];
  await buy(s, ann);
  assert.equal((await billing(s, ann)).plan, "free");
  await payFor(s, "cs_test_1");
  const st = s.store.billingState(me);
  assert.deepEqual([st.term_until, st.term_checkout], [termUntil(last, s.config.timezone), "cs_test_1"]);
  assert.equal(st.term_until, startOfDay(addDays(last, 1), s.config.timezone).toISOString(), "the end of that day in Hong Kong");
  assert.equal(s.store.checkout("cs_test_1")!.payment_intent, "pi_test_1");
  let b = await billing(s, ann);
  assert.deepEqual([b.plan, b.term.endsOn], ["term", last]);
  assert.equal((await plansOf(s, ann)).current, "term");
  /* The same news again, and a later paid-looking look at it: nothing changes. */
  s.store.setBillingState(me, { term_until: termUntil(addDays(last, -3), s.config.timezone) });   // would show if it were applied twice
  await webhook(s, "checkout.session.completed", { id: "cs_test_1", object: "checkout.session", status: "complete", payment_status: "paid", payment_intent: "pi_test_1", metadata: {} });
  assert.equal(s.store.billingState(me).term_until, termUntil(addDays(last, -3), s.config.timezone));

  /* No webhook: the student comes back and GET /home asks Stripe about the open Checkout. */
  await buy(s, ben);
  s.payments.pay("cs_test_2");
  assert.equal((await billing(s, ben)).plan, "term");
  assert.equal(s.store.billingState(benId).term_until, termUntil(last, s.config.timezone));
  assert.equal(s.store.checkout("cs_test_2")!.status, "complete");
});

test("semester pass: lectures use no free time and no balance; 15 hours a week still applies", async t => {
  const s = withTerm(t), ann = await s.signIn(), me = uid(s);
  await buy(s, ann); await payFor(s, "cs_test_1");
  s.store.addMoney({ user_id: me, kind: "topup", cents: 10000, ref: "cs_top" });
  lasting(s, 7200);
  const id = await readyLecture(s, ann);
  const u = s.store.usage(id)!;
  assert.deepEqual([u.covered, u.free_seconds, u.paid_seconds, u.amount_cents, u.seconds], ["term", 0, 0, 0, 7200]);
  const b = await billing(s, ann);
  assert.deepEqual([b.plan, b.free.leftSeconds, b.payg.balance], ["term", 5400, 100]);
  /* 15 hours this week, then 429. */
  lasting(s, 54000 - 7200);
  await readyLecture(s, ann, { courseId: s.store.lecture(id)!.course_id, title: "More" });
  const r = await add(s, ann, s.store.lecture(id)!.course_id, "upload");
  assert.equal(r.status, 429); assert.equal(isError(r).reason, "weekly_cap");
});

test("semester pass: buying another while one runs is 409; with no end date left in plans.json it is 409", async t => {
  const s = withTerm(t), token = await s.signIn(), last = s.config.plans.term.ends[0];
  await buy(s, token); await payFor(s, "cs_test_1");
  const again = await buy(s, token);
  assert.equal(again.status, 409);
  assert.equal(isError(again).message, `You already have the semester pass, until ${shortDate(last, true)}. It does not renew; you can buy the next one after that day.`);
  assert.equal(s.payments.requests.length, 1);

  const old = withTerm(t, { ends: [addDays(today(s), -5)] }), tok = await old.signIn();
  const none = await buy(old, tok);
  assert.equal(none.status, 409); assert.match(isError(none).message, /not on sale just now/);
  assert.equal(old.payments.requests.length, 0);
  /* A semester end less than minDays away does not count either. */
  const soon = withTerm(t, { ends: [addDays(today(s), 10)] });
  assert.equal((await buy(soon, await soon.signIn())).status, 409);
});

test("semester pass: a Checkout that is still open is closed when another is started, so only the latest can be paid", async t => {
  const s = withTerm(t), token = await s.signIn();
  await buy(s, token); await buy(s, token);
  assert.deepEqual(s.payments.expired, ["cs_test_1"]);
  assert.equal(s.store.checkout("cs_test_1")!.status, "expired");
  assert.equal(s.store.checkout("cs_test_2")!.status, "open");
  /* Without a Stripe key: { url: null }, nothing stored. */
  const off = setup({ realPlans: true, payments: false, plans: p => { p.term.ends = [addDays(localDate(new Date(), "Asia/Hong_Kong"), 60)]; } }); t.after(() => off.close());
  const r = await buy(off, await off.signIn());
  assert.deepEqual([r.status, r.body], [200, { url: null }]);
});

test("semester pass: bought 20 days before a semester ends, it runs to the next one (minDays 28)", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  await s.signIn(); const user = s.store.user(uid(s))!;
  /* 20 days before 2026-12-23 */
  assert.equal(await s.billing.buyTerm(user, ORIGIN, new Date("2026-12-03T04:00:00Z")), "https://checkout.stripe.test/cs_test_1");
  assert.deepEqual([s.payments.requests[0].productName, s.store.checkout("cs_test_1")!.plan], ["Halfold semester pass, until 28 May 2027", "2027-05-28"]);
  /* 29 days before: this one. */
  await s.billing.buyTerm(user, ORIGIN, new Date("2026-11-24T04:00:00Z"));
  assert.deepEqual([s.payments.requests[1].productName, s.store.checkout("cs_test_2")!.plan], ["Halfold semester pass, until 23 Dec 2026", "2026-12-23"]);
});

test("semester pass: a full refund ends it now, a part refund does not, a lost dispute ends it; the same event twice changes nothing", async t => {
  const s = withTerm(t), ann = await s.signIn(), me = uid(s), ben = await s.signIn("CODE-B"), benId = uid(s, "CODE-B"), cat = (s.store.addInviteCode("CODE-C", "Cat"), await s.signIn("CODE-C")), catId = uid(s, "CODE-C");
  const last = s.config.plans.term.ends[0], full = termUntil(last, s.config.timezone);
  const charge = (pi: string, refunded: number) => ({ id: "ch_" + pi, object: "charge", amount: 39800, amount_refunded: refunded, refunded: refunded === 39800, payment_intent: pi, currency: "hkd" });
  for (const tok of [ann, ben, cat]) { await buy(s, tok); }
  const pi = (n: number) => `pi_test_${n}`;
  await payFor(s, "cs_test_1"); await payFor(s, "cs_test_2"); await payFor(s, "cs_test_3");

  /* Part refund: goodwill, the pass stays; the share is remembered. */
  assert.equal((await webhook(s, "charge.refunded", charge(pi(1), 19900))).status, 200);
  assert.equal(s.store.billingState(me).term_until, full);
  assert.equal(s.store.checkout("cs_test_1")!.returned, 0.5);
  /* The rest refunded later: now it is all given back, and the pass ends now. */
  const before = Date.now();
  await webhook(s, "charge.refunded", charge(pi(1), 39800));
  const ended = s.store.billingState(me).term_until!;
  assert.ok(Date.parse(ended) >= before && Date.parse(ended) <= Date.now(), "ends now");
  assert.equal((await billing(s, ann)).plan, "free");
  /* The same event twice: not moved again. */
  await webhook(s, "charge.refunded", charge(pi(1), 39800));
  assert.equal(s.store.billingState(me).term_until, ended);

  /* A dispute lost is the whole payment. Won or still open: nothing. */
  await webhook(s, "charge.dispute.closed", { id: "dp_1", object: "dispute", status: "won", payment_intent: pi(2) });
  assert.equal(s.store.billingState(benId).term_until, full);
  await webhook(s, "charge.dispute.closed", { id: "dp_1", object: "dispute", status: "lost", payment_intent: pi(2) });
  assert.ok(Date.parse(s.store.billingState(benId).term_until!) <= Date.now());
  assert.equal((await billing(s, ben)).plan, "free");

  /* A refund of a pass that has ended already, or of one that is not the student's current pass, moves nothing later. */
  s.store.setBillingState(catId, { term_checkout: "cs_other" });
  await webhook(s, "charge.refunded", charge(pi(3), 39800));
  assert.equal(s.store.billingState(catId).term_until, full);
});

/* A term Checkout of the student's, paid (as the webhook would apply it), for the pass that ends on `day`. */
async function paidTerm(s: TestServer, userId: string, cs: string, day: string) {
  s.store.addCheckout({ id: cs, user_id: userId, card: "term", kind: "term", amount: 39800, plan: day });
  await s.billing.applyCheckout({ id: cs, status: "complete", paymentStatus: "paid", paymentIntent: "pi_" + cs, metadata: {} });
}

test("semester pass: two term Checkouts paid, refund either one: the pass stays", async t => {
  const s = withTerm(t), tz = s.config.timezone, [day, later] = s.config.plans.term.ends;
  t.mock.method(console, "warn", () => {});
  await s.signIn(); await s.signIn("CODE-B");
  const ann = uid(s), ben = uid(s, "CODE-B");
  /* The same last day paid twice (a slow payment method that arrived late, two tabs): refunding the second leaves the
     pass the first still pays for; refunding the first, the pass the second pays for. */
  await paidTerm(s, ann, "cs_A1", day); await paidTerm(s, ann, "cs_A2", day);
  await s.billing.moneyBack("pi_cs_A2", 1, "refund");
  assert.deepEqual([s.billing.planOf(ann), s.store.billingState(ann).term_until], ["term", termUntil(day, tz)]);
  await paidTerm(s, ben, "cs_B1", day); await paidTerm(s, ben, "cs_B2", day);
  await s.billing.moneyBack("pi_cs_B1", 1, "refund");
  assert.deepEqual([s.billing.planOf(ben), s.store.billingState(ben).term_until, s.store.billingState(ben).term_checkout], ["term", termUntil(day, tz), "cs_B2"]);
  /* Both refunded: nothing pays for it any more, and it ends now. */
  await s.billing.moneyBack("pi_cs_A1", 1, "refund");
  assert.equal(s.billing.planOf(ann), "free");
  assert.ok(Date.parse(s.store.billingState(ann).term_until!) <= Date.now());

  /* Two passes to different days: refunding the longer one leaves the shorter one, still paid for (a part refund is
     goodwill and keeps it). The shorter one refunded too: the pass ends. */
  const cat = (s.store.addInviteCode("CODE-C", "Cat"), await s.signIn("CODE-C"), uid(s, "CODE-C"));
  await paidTerm(s, cat, "cs_C1", day); await paidTerm(s, cat, "cs_C2", later);
  assert.equal(s.store.billingState(cat).term_until, termUntil(later, tz));
  await s.billing.moneyBack("pi_cs_C1", 0.5, "refund");
  await s.billing.moneyBack("pi_cs_C2", 1, "refund");
  assert.deepEqual([s.billing.planOf(cat), s.store.billingState(cat).term_until, s.store.billingState(cat).term_checkout], ["term", termUntil(day, tz), "cs_C1"]);
  await s.billing.moneyBack("pi_cs_C1", 1, "refund");
  assert.equal(s.billing.planOf(cat), "free");
});

test("semester pass: a Stripe pass refunded while a longer manual pass runs: the manual pass stays", async t => {
  const s = withTerm(t), tz = s.config.timezone, [day, later] = s.config.plans.term.ends;
  t.mock.method(console, "warn", () => {});
  await s.signIn(); await s.signIn("CODE-B");
  const ann = uid(s), ben = uid(s, "CODE-B");
  /* Given by hand (npm run plan -- give --term-until) after the Stripe pass: the hand-given one is the student's now. */
  await paidTerm(s, ann, "cs_A", day);
  s.billing.giveTerm(ann, later);
  assert.deepEqual([s.store.billingState(ann).term_until, s.store.billingState(ann).term_checkout], [termUntil(later, tz), null]);
  await s.billing.moneyBack("pi_cs_A", 1, "refund");
  assert.deepEqual([s.billing.planOf(ann), s.store.billingState(ann).term_until], ["term", termUntil(later, tz)]);
  /* Given by hand first, and a shorter Stripe pass paid while it runs (a Checkout opened before): refunding it leaves the
     hand-given pass. */
  s.billing.giveTerm(ben, later);
  await paidTerm(s, ben, "cs_B", day);
  assert.deepEqual([s.store.billingState(ben).term_until, s.store.billingState(ben).term_checkout], [termUntil(later, tz), null]);
  await s.billing.moneyBack("pi_cs_B", 1, "refund");
  assert.deepEqual([s.billing.planOf(ben), s.store.billingState(ben).term_until], ["term", termUntil(later, tz)]);
});

test("semester pass: when it ends the student is back on the free plan, or on pay as you go if that was on", async t => {
  const s = withTerm(t), ann = await s.signIn(), me = uid(s), last = s.config.plans.term.ends[0];
  s.store.setBillingState(me, { payg_on: 1, payg_since: new Date().toISOString() });
  await buy(s, ann); await payFor(s, "cs_test_1");
  assert.deepEqual([s.billing.planOf(me), s.billing.planOf(me, new Date(startOfDay(last, s.config.timezone).getTime() + 20 * 3600_000))], ["term", "term"], "the whole last day");
  const after = new Date(startOfDay(addDays(last, 1), s.config.timezone).getTime() + 1000);
  assert.equal(s.billing.planOf(me, after), "payg");
  s.store.setBillingState(me, { payg_on: 0 });
  assert.equal(s.billing.planOf(me, after), "free");
  assert.equal(s.billing.view(me, after).plan, "free");
});

/* ---------- pay as you go ---------- */
const payg = (s: TestServer, token: string, json: unknown) => s.call("POST", "/billing/payg", { token, json });
const topUp = (s: TestServer, token: string, amount: unknown) => s.call("POST", "/billing/topup", { token, json: { amount }, headers: { Origin: ORIGIN } });
/* `amount` (HK$) added to the balance: a top up paid in Checkout, and Stripe's webhook saying so. */
async function added(s: TestServer, token: string, amount: number) {
  const r = await topUp(s, token, amount);
  assert.equal(r.status, 200, r.text);
  return payFor(s, String(r.body.url).split("/").pop()!);
}
const charged = (u: UsageRow) => ({ covered: u.covered, free_seconds: u.free_seconds, paid_seconds: u.paid_seconds, debt_seconds: u.debt_seconds, amount_cents: u.amount_cents });
/* The lecture's lines in the money table (its charge, negative). */
const lectureMoney = (s: TestServer, id: string) => s.store.db.prepare("SELECT cents FROM money WHERE kind = 'lecture' AND ref = ?").all(id).map(r => Number(r.cents));
const moneyOf = (s: TestServer, userId: string, kind: string) =>
  s.store.db.prepare("SELECT cents, ref FROM money WHERE user_id = ? AND kind = ? ORDER BY id").all(userId, kind).map(r => ({ cents: Number(r.cents), ref: r.ref }));
/* 10:00 in Hong Kong on a day. */
const tenOn = (s: TestServer, day: string) => new Date(startOfDay(day, s.config.timezone).getTime() + 10 * 3600_000);
/* As if the lecture's recording had arrived at `at`: counted again, in the week and month of `at`. */
const arrived = (s: TestServer, id: string, at: Date) => { s.store.setMediaAt(id, at.toISOString()); s.billing.counted(id, at); return s.store.usage(id)!; };
const refused = (status: number, reason: string) => (e: unknown) => e instanceof HttpError && e.status === status && e.reason === reason;
const until = async (ok: () => boolean) => { for (let i = 0; i < 400 && !ok(); i++) await new Promise(r => setTimeout(r, 5)); assert.ok(ok()); };

test("pay as you go: turning it on with method card is 400; with balance it is on and nothing is paid yet", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s);
  const card = await payg(s, token, { method: "card" });
  assert.equal(card.status, 400);
  assert.equal(isError(card).message, "Pay as you go works by adding money first: choose Add money.");
  for (const method of ["Balance", "", 1, null]) assert.equal((await payg(s, token, { method })).status, 400, JSON.stringify(method));
  assert.equal(s.store.billingState(me).payg_on, 0);

  const before = Date.now(), on = await payg(s, token, { method: "balance" });
  assert.equal(on.status, 200);
  assert.deepEqual(UrlReplySchema.parse(on.body), { url: null });
  const st = s.store.billingState(me);
  assert.equal(st.payg_on, 1);
  assert.ok(Date.parse(st.payg_since!) >= before - 1000 && Date.parse(st.payg_since!) <= Date.now(), st.payg_since!);
  const b = await billing(s, token);
  assert.deepEqual([b.plan, b.payg.method, b.payg.balance, b.payg.monthSeconds, b.payg.monthAmount], ["payg", "balance", 0, 0, 0]);
  assert.equal(s.payments.requests.length, 0, "nothing to pay, no Checkout");
  assert.deepEqual(moneyOf(s, me, "topup"), []);
  /* On again (no method given counts as the balance): still on since the first time. A card while on: 400, still on. */
  assert.equal((await payg(s, token, {})).status, 200);
  assert.equal(s.store.billingState(me).payg_since, st.payg_since);
  assert.equal((await payg(s, token, { method: "card" })).status, 400);
  assert.equal(s.store.billingState(me).payg_on, 1);
});

test("top up: amount outside 20..2000 or not a whole number is 400; HK$118 opens a Checkout for 11800 cents and turns pay as you go on", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s);
  for (const amount of [19, 2001, 0, -118, 118.5, "118", null, true, [118]]) {
    const r = await topUp(s, token, amount);
    assert.equal(r.status, 400, JSON.stringify(amount));
    assert.equal(isError(r).message, "Choose a whole amount from HK$20 to HK$2000.");
  }
  assert.equal((await s.call("POST", "/billing/topup", { token, json: {} })).status, 400);
  assert.deepEqual([s.payments.requests.length, s.store.billingState(me).payg_on], [0, 0]);

  const r = await topUp(s, token, 118);
  assert.equal(r.status, 200);
  assert.deepEqual(UrlReplySchema.parse(r.body), { url: "https://checkout.stripe.test/cs_test_1" });
  assert.deepEqual(s.payments.requests, [{
    productName: "Halfold balance, HK$118", currency: "hkd", amount: 11800,
    successUrl: ORIGIN + "/#/settings", cancelUrl: ORIGIN + "/#/settings", userId: me, email: null,
    metadata: { user: me, kind: "topup", amount: "11800" }
  }]);
  const row = s.store.checkout("cs_test_1")!;
  assert.deepEqual([row.card, row.kind, row.amount, row.plan, row.status, row.user_id], ["topup", "topup", 11800, null, "open", me]);
  assert.equal(s.store.billingState(me).payg_on, 1);
  const b = await billing(s, token);
  assert.deepEqual([b.plan, b.payg.method, b.payg.balance], ["payg", "balance", 0], "nothing is added before it is paid");
  /* The smallest and the largest. Each closes the Checkout still open before it, so only the latest can be paid. */
  assert.equal((await topUp(s, token, 20)).status, 200);
  assert.equal((await topUp(s, token, 2000)).status, 200);
  assert.deepEqual(s.payments.requests.map(q => [q.productName, q.amount]), [["Halfold balance, HK$118", 11800], ["Halfold balance, HK$20", 2000], ["Halfold balance, HK$2000", 200000]]);
  assert.deepEqual(s.payments.expired, ["cs_test_1", "cs_test_2"]);

  /* Stripe cannot be reached: 502, and nothing is turned on. Without a Stripe key: { url: null }, nothing stored. */
  const ben = await s.signIn("CODE-B"), benId = uid(s, "CODE-B");
  s.payments.error = new Error("Stripe 500: busy");
  assert.equal((await topUp(s, ben, 50)).status, 502);
  assert.equal(s.store.billingState(benId).payg_on, 0);
  s.payments.error = null;
  const off = setup({ realPlans: true, payments: false }); t.after(() => off.close());
  const r2 = await topUp(off, await off.signIn(), 50);
  assert.deepEqual([r2.status, r2.body], [200, { url: null }]);
  assert.equal(off.store.openCheckouts(uid(off), ago(1)).length, 0);
});

test("top up: paid once however often Stripe says so (webhook twice, and the student coming back meanwhile)", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s);
  await topUp(s, token, 118);
  assert.equal((await billing(s, token)).payg.balance, 0);
  const info = s.payments.pay("cs_test_1");
  const paid = { id: "cs_test_1", object: "checkout.session", status: "complete", payment_status: "paid", payment_intent: info.paymentIntent, metadata: info.metadata };
  /* The webhook, the student back on the home page (which asks Stripe about the open Checkout), and the webhook again, at once. */
  const [first, , again] = await Promise.all([webhook(s, "checkout.session.completed", paid), billing(s, token), webhook(s, "checkout.session.completed", paid)]);
  assert.deepEqual([first.status, again.status], [200, 200]);
  assert.equal(s.store.balanceCents(me), 11800);
  assert.deepEqual(moneyOf(s, me, "topup"), [{ cents: 11800, ref: "cs_test_1" }]);
  assert.deepEqual([s.store.checkout("cs_test_1")!.status, s.store.checkout("cs_test_1")!.payment_intent], ["complete", "pi_test_1"]);
  /* Later news of it gives nothing either; the home page no longer asks about it. */
  await webhook(s, "checkout.session.async_payment_succeeded", paid);
  const asked = s.payments.fetched.length;
  assert.equal((await billing(s, token)).payg.balance, 118);
  assert.equal(s.payments.fetched.length, asked);

  /* No webhook yet: the student comes back and GET /home asks Stripe; the webhook that comes after gives nothing. */
  await topUp(s, token, 50); s.payments.pay("cs_test_2");
  assert.equal((await billing(s, token)).payg.balance, 168);
  await webhook(s, "checkout.session.completed", { ...paid, id: "cs_test_2", payment_intent: "pi_test_2" });
  assert.equal(s.store.balanceCents(me), 16800);
  /* A payment that takes time (complete, unpaid): added when it succeeds; one that fails, or a Checkout that expires, adds nothing. */
  await topUp(s, token, 20); s.payments.pay("cs_test_3", { paymentStatus: "unpaid" });
  await webhook(s, "checkout.session.completed", { ...paid, id: "cs_test_3", payment_status: "unpaid", payment_intent: "pi_test_3" });
  assert.equal(s.store.balanceCents(me), 16800);
  await webhook(s, "checkout.session.async_payment_succeeded", { ...paid, id: "cs_test_3", payment_intent: "pi_test_3" });
  assert.equal(s.store.balanceCents(me), 18800);
  await topUp(s, token, 20); s.payments.pay("cs_test_4", { paymentStatus: "unpaid" });
  await webhook(s, "checkout.session.async_payment_failed", { ...paid, id: "cs_test_4", payment_status: "unpaid", payment_intent: "pi_test_4" });
  await topUp(s, token, 20);
  await webhook(s, "checkout.session.expired", { id: "cs_test_5", object: "checkout.session", status: "expired", payment_status: "unpaid", metadata: info.metadata });
  assert.deepEqual([s.store.checkout("cs_test_4")!.status, s.store.checkout("cs_test_5")!.status], ["failed", "expired"]);
  assert.equal(s.store.balanceCents(me), 18800);
  assert.deepEqual(moneyOf(s, me, "topup").map(m => m.ref), ["cs_test_1", "cs_test_2", "cs_test_3"]);
});

test("pay as you go: free time first, then HK$4 an hour from the balance, by the cent", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s);
  await added(s, token, 50);
  lasting(s, 3600);
  const first = await readyLecture(s, token), courseId = s.store.lecture(first)!.course_id;
  assert.deepEqual(charged(s.store.usage(first)!), { covered: "payg", free_seconds: 3600, paid_seconds: 0, debt_seconds: 0, amount_cents: 0 });
  assert.equal(s.store.balanceCents(me), 5000);
  /* 90 minutes, with 30 minutes of free time left: an hour from the balance, HK$4. */
  lasting(s, 5400);
  const second = await readyLecture(s, token, { courseId });
  assert.deepEqual(charged(s.store.usage(second)!), { covered: "payg", free_seconds: 1800, paid_seconds: 3600, debt_seconds: 0, amount_cents: 400 });
  assert.deepEqual(lectureMoney(s, second), [-400]);
  assert.equal(s.store.balanceCents(me), 4600);
  /* Rounded to the cent: 601 seconds at HK$4 an hour is HK$0.6678, 67 cents. */
  lasting(s, 601);
  const third = await readyLecture(s, token, { courseId });
  assert.deepEqual(charged(s.store.usage(third)!), { covered: "payg", free_seconds: 0, paid_seconds: 601, debt_seconds: 0, amount_cents: 67 });
  assert.equal(s.store.balanceCents(me), 4533);
  const b = await billing(s, token);
  assert.deepEqual([b.plan, b.free.leftSeconds, b.payg.balance, b.payg.monthSeconds, b.payg.monthAmount], ["payg", 0, 45.3, 4201, 4.7]);
});

test("pay as you go: the month stops at HK$118; the next lecture that month costs nothing; a new month starts again", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s);
  await added(s, token, 236);
  /* 15-hour lectures, each in its own week of October 2026 and one in November: 1.5 hours free, 13.5 hours at HK$4 (HK$54). */
  lasting(s, 54000);
  const ids: string[] = [], rows: UsageRow[] = [];
  for (const day of ["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02"]) {
    const id = await readyLecture(s, token);
    ids.push(id); rows.push(arrived(s, id, tenOn(s, day)));
  }
  assert.deepEqual(rows.map(u => [u.month, u.free_seconds, u.paid_seconds, u.debt_seconds, u.amount_cents]), [
    ["2026-10", 5400, 48600, 0, 5400], ["2026-10", 5400, 48600, 0, 5400],
    ["2026-10", 5400, 48600, 0, 1000],   // HK$10 reaches the ceiling; the rest of the lecture costs nothing
    ["2026-10", 5400, 48600, 0, 0],      // past the ceiling, whatever the balance
    ["2026-11", 5400, 48600, 0, 5400]]);
  assert.equal(s.store.balanceCents(me), 23600 - 17200);
  /* Counted again (its length read again): still within the ceiling. */
  arrived(s, ids[2], tenOn(s, "2026-10-19"));
  assert.equal(s.store.usage(ids[2])!.amount_cents, 1000);
  assert.equal(s.store.balanceCents(me), 6400);
  const oct = s.billing.view(me, tenOn(s, "2026-10-30")).payg, nov = s.billing.view(me, tenOn(s, "2026-11-03")).payg;
  assert.deepEqual([oct.monthAmount, oct.monthSeconds, oct.billOn, oct.balance], [118, 4 * 48600, "2026-10-31", 64]);
  assert.deepEqual([nov.monthAmount, nov.monthSeconds, nov.billOn], [54, 48600, "2026-11-30"]);
});

test("pay as you go: balance at 0 and free time used up is 402 balance_empty; after the ceiling it is allowed", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn();
  assert.equal((await payg(s, token, { method: "balance" })).status, 200);
  lasting(s, 5400);
  const courseId = s.store.lecture(await readyLecture(s, token))!.course_id;
  for (const source of ["record", "tab", "upload", "link"]) {
    const r = await add(s, token, courseId, source);
    assert.equal(r.status, 402, source); assert.equal(isError(r).reason, "balance_empty", source);
  }
  assert.equal(isError(await add(s, token, courseId, "upload")).message,
    `Your balance and this week's free recording time are used up. Add money to your balance to record now, or wait until Monday ${shortDate(nextMonday(s))}, when the free time is back.`);
  assert.equal((await add(s, token, courseId, "slides")).status, 200);
  /* Money added: it can start. */
  await added(s, token, 20);
  assert.equal((await add(s, token, courseId, "upload")).status, 200);

  /* HK$118 added and all of it used in October 2026, reaching the ceiling: the balance is 0 and the week's free time used
     up, and recording is still allowed until the month ends. */
  const ben = await s.signIn("CODE-B"), benId = uid(s, "CODE-B");
  await added(s, ben, 118);
  lasting(s, 54000);
  const c2 = await course(s, ben);
  for (const day of ["2026-10-05", "2026-10-12", "2026-10-19"]) arrived(s, await readyLecture(s, ben, { courseId: c2 }), tenOn(s, day));
  lasting(s, 7200);
  arrived(s, await readyLecture(s, ben, { courseId: c2 }), tenOn(s, "2026-10-26"));
  const late = tenOn(s, "2026-10-28"), v = s.billing.view(benId, late);
  assert.deepEqual([v.payg.balance, v.payg.monthAmount, v.free.leftSeconds], [0, 118, 0]);
  assert.doesNotThrow(() => s.billing.checkStart(benId, c2, late));
  /* Recording live that week: only the 15 hours a week limit it. */
  const live = (await add(s, ben, c2, "record")).body.id as string;
  s.store.db.prepare("UPDATE lectures SET created_at = ? WHERE id = ?").run(late.toISOString(), live);
  assert.deepEqual(s.billing.liveLimit(benId, s.store.lecture(live)!, late), { left: 54000 - 7200, by: "weekly" });
  /* A new month: the ceiling starts again, and with the balance at 0 and that week's free time used up, 402. */
  lasting(s, 5400);
  arrived(s, await readyLecture(s, ben, { courseId: c2 }), tenOn(s, "2026-11-02"));
  assert.throws(() => s.billing.checkStart(benId, c2, tenOn(s, "2026-11-04")), refused(402, "balance_empty"));
});

test("pay as you go: the balance runs out inside a lecture: it stops at 0 and the rest is owed to next week", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s);
  await added(s, token, 20);   // 5 hours at HK$4
  /* Live, before anything is recorded: the week's free time and the hours the balance buys. */
  const live = (await add(s, token, await course(s, token), "record")).body.id as string;
  assert.deepEqual(s.billing.liveLimit(me, s.store.lecture(live)!), { left: 5400 + 18000, by: "balance" });
  assert.equal((await s.call("DELETE", `/lectures/${live}`, { token })).status, 204);
  /* 8.5 hours: 1.5 free, 5 from the balance, 2 owed. */
  lasting(s, 30600);
  const id = await readyLecture(s, token);
  assert.deepEqual(charged(s.store.usage(id)!), { covered: "payg", free_seconds: 5400, paid_seconds: 18000, debt_seconds: 7200, amount_cents: 2000 });
  assert.equal(s.store.balanceCents(me), 0);
  /* Next week's free time all goes to what is owed, and half an hour of the week after's. */
  const b = await billing(s, token);
  assert.deepEqual([b.payg.balance, b.free.leftSeconds, b.free.resetsOn], [0, 0, addDays(monday(s), 14)]);
  assert.equal(s.billing.view(me, new Date(Date.now() + 7 * DAY)).free.leftSeconds, 0);
  assert.equal(s.billing.view(me, new Date(Date.now() + 14 * DAY)).free.leftSeconds, 3600);
  const r = await add(s, token, s.store.lecture(id)!.course_id, "upload");
  assert.equal(r.status, 402); assert.equal(isError(r).reason, "balance_empty");
});

test("pay as you go turned on and never topped up gets no more than the free plan", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const ann = await s.signIn(), annId = uid(s), ben = await s.signIn("CODE-B"), benId = uid(s, "CODE-B");
  assert.equal((await payg(s, ben, { method: "balance" })).status, 200);
  const liveA = await liveLecture(s, ann), liveB = await liveLecture(s, ben);
  lasting(s, 7200);
  const a = await readyLecture(s, ann, { courseId: s.store.lecture(liveA)!.course_id }), b = await readyLecture(s, ben, { courseId: s.store.lecture(liveB)!.course_id });
  assert.deepEqual(charged(s.store.usage(a)!), { covered: "free", free_seconds: 5400, paid_seconds: 0, debt_seconds: 1800, amount_cents: 0 });
  assert.deepEqual(charged(s.store.usage(b)!), { covered: "payg", free_seconds: 5400, paid_seconds: 0, debt_seconds: 1800, amount_cents: 0 });
  assert.equal(s.store.balanceCents(benId), 0);
  for (const at of [new Date(), new Date(Date.now() + 7 * DAY)]) assert.deepEqual(s.billing.view(benId, at).free, s.billing.view(annId, at).free);
  /* Neither can start another lecture this week, and the live lectures already recording have nothing left. */
  const ra = await add(s, ann, s.store.lecture(a)!.course_id, "upload"), rb = await add(s, ben, s.store.lecture(b)!.course_id, "upload");
  assert.deepEqual([ra.status, isError(ra).reason, rb.status, isError(rb).reason], [402, "free_quota", 402, "balance_empty"]);
  assert.deepEqual([s.billing.liveLimit(annId, s.store.lecture(liveA)!), s.billing.liveLimit(benId, s.store.lecture(liveB)!)], [{ left: 0, by: "free" }, { left: 0, by: "balance" }]);
});

test("a lecture that fails gives its charge back; after Try again it is charged once", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s);
  await added(s, token, 50);
  lasting(s, 9000);   // 2.5 hours: 1.5 free, an hour from the balance
  const id = await uploadedLecture(s, token);
  let open!: () => void; s.notes.gate = new Promise(r => { open = r; });
  s.notes.replies = [new Error("DeepSeek replied 500: busy")];
  await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 9000 } });
  await until(() => s.notes.calls.length > 0);
  assert.deepEqual([s.store.usage(id)!.amount_cents, lectureMoney(s, id), s.store.balanceCents(me)], [400, [-400], 4600], "charged once its length is known");
  s.notes.gate = null; open(); await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "failed");
  assert.deepEqual([s.store.usage(id), lectureMoney(s, id), s.store.balanceCents(me)], [undefined, [], 5000]);

  assert.equal((await s.call("POST", `/lectures/${id}/retry`, { token })).status, 200);
  await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "ready");
  assert.deepEqual([s.store.usage(id)!.amount_cents, lectureMoney(s, id), s.store.balanceCents(me)], [400, [-400], 4600]);
  /* Its length read again: the same charge, still one line. */
  s.billing.counted(id);
  assert.deepEqual([lectureMoney(s, id), s.store.balanceCents(me)], [[-400], 4600]);
});

test("refunds of a top up: in full, in part, two parts in the wrong order, a lost dispute; the balance can go below 0 only by a refund", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  s.store.addInviteCode("CODE-C", "Cat"); s.store.addInviteCode("CODE-D", "Dan");
  const ann = await s.signIn(), ben = await s.signIn("CODE-B"), cat = await s.signIn("CODE-C"), dan = await s.signIn("CODE-D");
  const [annId, benId, catId, danId] = ["CODE-A", "CODE-B", "CODE-C", "CODE-D"].map(c => uid(s, c));
  const charge = (pi: string, amount: number, refunded: number) => ({ id: "ch_" + pi, object: "charge", amount, amount_refunded: refunded, refunded: refunded === amount, payment_intent: pi, currency: "hkd" });
  const refund = (pi: string, amount: number, refunded: number) => webhook(s, "charge.refunded", charge(pi, amount, refunded));
  const pa = (await added(s, ann, 118)).paymentIntent!, pb = (await added(s, ben, 100)).paymentIntent!;
  const pc = (await added(s, cat, 200)).paymentIntent!, pd = (await added(s, dan, 50)).paymentIntent!;

  /* In full: back to 0; the same event again takes nothing more. */
  assert.equal((await refund(pa, 11800, 11800)).status, 200);
  assert.equal(s.store.balanceCents(annId), 0);
  await refund(pa, 11800, 11800);
  assert.deepEqual(moneyOf(s, annId, "refund"), [{ cents: -11800, ref: pa }]);
  assert.equal(s.store.checkout("cs_test_1")!.returned, 1);
  /* In part, then the rest. */
  await refund(pb, 10000, 2500);
  assert.equal(s.store.balanceCents(benId), 7500);
  await refund(pb, 10000, 10000);
  assert.equal(s.store.balanceCents(benId), 0);
  assert.deepEqual(moneyOf(s, benId, "refund").map(m => m.cents), [-2500, -7500]);
  /* Two parts whose events come in the wrong order: HK$120 given back in all, then the news of the first HK$50. */
  await refund(pc, 20000, 12000);
  await refund(pc, 20000, 5000);
  assert.equal(s.store.balanceCents(catId), 8000);
  await refund(pc, 20000, 20000);
  assert.equal(s.store.balanceCents(catId), 0);
  assert.deepEqual(moneyOf(s, catId, "refund").map(m => m.cents), [-12000, -8000]);
  /* A dispute: won changes nothing; lost takes back what was not refunded already, once. */
  await refund(pd, 5000, 1000);
  await webhook(s, "charge.dispute.closed", { id: "dp_1", object: "dispute", status: "won", payment_intent: pd });
  assert.equal(s.store.balanceCents(danId), 4000);
  await webhook(s, "charge.dispute.closed", { id: "dp_1", object: "dispute", status: "lost", payment_intent: pd });
  await webhook(s, "charge.dispute.closed", { id: "dp_1", object: "dispute", status: "lost", payment_intent: pd });
  assert.equal(s.store.balanceCents(danId), 0);
  assert.equal((await billing(s, dan)).payg.balance, 0);

  /* Below 0 only by a refund: Ann adds HK$20 and records an hour past her free time (HK$4), then the HK$20 is refunded in
     full. The refund is kept and logged; she cannot start a lecture that would be paid from it. */
  const warn = t.mock.method(console, "warn", () => {});
  const pe = (await added(s, ann, 20)).paymentIntent!;
  lasting(s, 9000);
  const id = await readyLecture(s, ann);
  assert.equal(s.store.balanceCents(annId), 1600);
  await refund(pe, 2000, 2000);
  assert.equal(s.store.balanceCents(annId), -400);
  assert.ok(warn.mock.calls.some(c => String(c.arguments[0]).includes("below 0")), "a warning is logged");
  assert.equal((await billing(s, ann)).payg.balance, -4);
  const r = await add(s, ann, s.store.lecture(id)!.course_id, "upload");
  assert.equal(r.status, 402); assert.equal(isError(r).reason, "balance_empty");
});

test("turning pay as you go off keeps the balance; recordings are kept for 30 days from that day", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  s.store.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('plans_since', ?)").run(ago(100));
  const token = await s.signIn(), me = uid(s), tz = s.config.timezone;
  const audio = async (id: string) => (await s.call("GET", `/lectures/${id}`, { token })).body.detail.audio;
  await added(s, token, 50);
  const old = await readyLecture(s, token);   // 10 minutes of free time
  s.store.db.prepare("UPDATE lectures SET created_at = ? WHERE id = ?").run(ago(40), old);
  assert.deepEqual(Object.keys(await audio(old)), ["url"], "kept for good while pay as you go is on");

  const before = Date.now(), off = await s.call("DELETE", "/billing/payg", { token });
  assert.equal(off.status, 204);
  const st = s.store.billingState(me);
  assert.equal(st.payg_on, 0);
  assert.ok(Date.parse(st.payg_off_at!) >= before - 1000 && Date.parse(st.payg_off_at!) <= Date.now(), st.payg_off_at!);
  let b = await billing(s, token);
  assert.deepEqual([b.plan, b.payg.method, b.payg.balance], ["free", null, 50]);
  /* 40 days old: kept 30 days from the day pay as you go was turned off, not from the lecture's day. */
  assert.equal((await audio(old)).keptUntil, addDays(today(s), 30));
  /* Turned off two days ago, and off again now: the day stays (turning it off again does not keep recordings longer). */
  const twoDaysAgo = ago(2);
  s.store.setBillingState(me, { payg_off_at: twoDaysAgo });
  assert.equal((await s.call("DELETE", "/billing/payg", { token })).status, 204);
  assert.equal(s.store.billingState(me).payg_off_at, twoDaysAgo);
  assert.equal((await audio(old)).keptUntil, addDays(localDate(new Date(twoDaysAgo), tz), 30));
  /* Off, the balance is not used: a lecture past the free time owes the rest to next week, as on the free plan. */
  lasting(s, 7200);
  const id = await readyLecture(s, token);
  assert.deepEqual(charged(s.store.usage(id)!), { covered: "free", free_seconds: 4800, paid_seconds: 0, debt_seconds: 2400, amount_cents: 0 });
  assert.equal(s.store.balanceCents(me), 5000);
  /* On again: the balance is there to use, and recordings are kept for good again. */
  assert.equal((await payg(s, token, { method: "balance" })).status, 200);
  b = await billing(s, token);
  assert.deepEqual([b.plan, b.payg.method, b.payg.balance], ["payg", "balance", 50]);
  assert.deepEqual(Object.keys(await audio(old)), ["url"]);
});

test("GET /home billing.payg: balance, monthSeconds, monthAmount, billOn, method", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s), tz = s.config.timezone, month = monthOf(new Date(), tz);
  const shown = async () => (await billing(s, token)).payg;
  const none = { ratePerHour: 4, monthlyCap: 118, monthSeconds: 0, monthAmount: 0, billOn: addDays(month.next, -1), method: null, cardLast4: "", balance: 0, topUpOptions: [50, 118, 236] };
  assert.deepEqual(await shown(), none);
  await added(s, token, 50);
  assert.deepEqual(await shown(), { ...none, method: "balance", balance: 50 });
  /* 2.5 hours (an hour paid, HK$4) last month: it came off the balance, but it is not this month's. Then the same this month. */
  lasting(s, 9000);
  arrived(s, await readyLecture(s, token), new Date(month.start.getTime() - 8 * DAY));
  await readyLecture(s, token);
  assert.deepEqual(await shown(), { ...none, method: "balance", balance: 42, monthSeconds: 3600, monthAmount: 4 });
  /* Off: no method; the balance and this month's figures stay. */
  assert.equal((await s.call("DELETE", "/billing/payg", { token })).status, 204);
  assert.deepEqual(await shown(), { ...none, balance: 42, monthSeconds: 3600, monthAmount: 4 });
  /* billOn: the last day of the month in Hong Kong. */
  assert.equal(s.billing.view(me, new Date("2026-11-30T15:59:00Z")).payg.billOn, "2026-11-30");
  assert.equal(s.billing.view(me, new Date("2026-11-30T16:00:00Z")).payg.billOn, "2026-12-31");
  assert.equal(s.billing.view(me, new Date("2027-02-10T04:00:00Z")).payg.billOn, "2027-02-28");
});

test("recordings: kept 30 days on the free plan, for good while paid, 30 days from when paid time ended", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const tz = s.config.timezone, on = (iso: string) => localDate(new Date(iso), tz);
  const audio = async (token: string, id: string) => (await s.call("GET", `/lectures/${id}`, { token })).body.detail.audio;
  /* Billing began on this server 100 days ago; both lectures are 40 days old. */
  s.store.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('plans_since', ?)").run(ago(100));
  const ann = await s.signIn(), ben = await s.signIn("CODE-B"), benId = uid(s, "CODE-B");
  const never = await readyLecture(s, ann), paid = await readyLecture(s, ben);
  s.store.db.prepare("UPDATE lectures SET created_at = ?").run(ago(40));
  assert.equal((await audio(ann, never)).keptUntil, addDays(on(ago(40)), 30));
  assert.equal((await home(s, ann)).usage!.audioDays, 30);

  /* The semester pass: kept for good, and no audioDays. */
  s.store.setBillingState(benId, { term_until: termUntil(addDays(today(s), 30), tz) });
  assert.deepEqual(Object.keys(await audio(ben, paid)), ["url"]);
  assert.equal((await home(s, ben)).usage!.audioDays, undefined);
  /* It ended two days ago: 30 days from that day. */
  const ended = ago(2);
  s.store.setBillingState(benId, { term_until: ended });
  assert.equal(s.billing.paidEnd(benId), ended);
  assert.equal((await audio(ben, paid)).keptUntil, addDays(on(ended), 30));
  assert.equal((await home(s, ben)).usage!.audioDays, 30);
  /* Pay as you go on, with a top up paid: for good again; turned off a day ago: 30 days from then, the later of the two. */
  s.store.addCheckout({ id: "cs_top", user_id: benId, card: "topup", kind: "topup", amount: 2000 });
  s.store.closeCheckout("cs_top", "complete");
  s.store.setBillingState(benId, { payg_on: 1 });
  assert.deepEqual(Object.keys(await audio(ben, paid)), ["url"]);
  const off = ago(1);
  s.store.setBillingState(benId, { payg_on: 0, payg_off_at: off });
  assert.equal(s.billing.paidEnd(benId), off);
  assert.equal((await audio(ben, paid)).keptUntil, addDays(on(off), 30));

  assert.equal(await sweepAudio(s), 1);   // the one never paid for, 40 days old
  assert.equal(s.files.exists(never, "audio.m4a"), false); assert.equal(s.files.exists(paid, "audio.m4a"), true);
  assert.equal(await sweepAudio(s, new Date(Date.now() + 29 * DAY)), 0);
  assert.equal(await sweepAudio(s, new Date(Date.now() + 30 * DAY)), 1);
});

test("recordings: pay as you go keeps them for good only once a top up has been paid", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  s.store.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('plans_since', ?)").run(ago(100));
  const token = await s.signIn(), me = uid(s), tz = s.config.timezone, free30 = addDays(localDate(new Date(ago(40)), tz), 30);
  const audio = async (id: string) => (await s.call("GET", `/lectures/${id}`, { token })).body.detail.audio;
  const id = await readyLecture(s, token);
  s.store.db.prepare("UPDATE lectures SET created_at = ? WHERE id = ?").run(ago(40), id);
  /* On with nothing paid: the free plan's 30 days (a switch that costs nothing does not keep recordings for good). */
  assert.equal((await payg(s, token, { method: "balance" })).status, 200);
  assert.equal(s.billing.planOf(me), "payg");
  assert.equal((await audio(id)).keptUntil, free30);
  assert.equal((await home(s, token)).usage!.audioDays, 30);
  /* A top up opened and not paid yet: still 30 days. Paid: kept for good. */
  const r = await topUp(s, token, 20);
  assert.equal((await audio(id)).keptUntil, free30);
  await payFor(s, String(r.body.url).split("/").pop()!);
  assert.deepEqual(Object.keys(await audio(id)), ["url"]);
  assert.equal((await home(s, token)).usage!.audioDays, undefined);
});

test("recordings of a pass holder from before 2026-11-29 (the passes table) are kept 30 days from the day that pass ended or ends", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  s.store.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('plans_since', ?)").run(ago(10));
  const tz = s.config.timezone, on = (iso: string) => localDate(new Date(iso), tz), soon = new Date(Date.now() + 20 * DAY).toISOString();
  const audio = async (token: string, id: string) => (await s.call("GET", `/lectures/${id}`, { token })).body.detail.audio;
  const ann = await s.signIn(), ben = await s.signIn("CODE-B"), cat = (s.store.addInviteCode("CODE-C", "Cat"), await s.signIn("CODE-C"));
  const a = await readyLecture(s, ann), b = await readyLecture(s, ben), c = await readyLecture(s, cat);
  s.store.db.prepare("UPDATE lectures SET created_at = ?").run(ago(100));
  const oldPass = (userId: string, until: string) => s.store.db.prepare("INSERT INTO passes (user_id, plan, until, updated_at) VALUES (?, 'plus', ?, ?)").run(userId, until, ago(120));
  oldPass(uid(s), ago(5)); oldPass(uid(s, "CODE-B"), soon);
  /* Ended 5 days ago: 30 days from that day. Still running: 30 days from the day it ends, not for good. No old pass: from
     the day plans began on this server. */
  assert.equal((await audio(ann, a)).keptUntil, addDays(on(ago(5)), 30));
  assert.equal((await audio(ben, b)).keptUntil, addDays(on(soon), 30));
  assert.equal((await audio(cat, c)).keptUntil, addDays(on(ago(10)), 30));
  /* The old pass does not make anyone paid. */
  assert.deepEqual([s.billing.planOf(uid(s)), s.billing.planOf(uid(s, "CODE-B"))], ["free", "free"]);
  assert.equal((await home(s, ben)).usage!.audioDays, 30);
  /* The sweep at start deletes none of them; later, each on its own day. */
  assert.equal(await sweepAudio(s), 0);
  assert.equal(await sweepAudio(s, new Date(Date.now() + 21 * DAY)), 1);
  assert.equal(s.files.exists(c, "audio.m4a"), false);
  assert.equal(await sweepAudio(s, new Date(Date.now() + 26 * DAY)), 1);
  assert.equal(s.files.exists(a, "audio.m4a"), false);
  assert.equal(await sweepAudio(s, new Date(Date.now() + 50 * DAY)), 0);
  assert.equal(await sweepAudio(s, new Date(Date.now() + 51 * DAY)), 1);
});

test("plans.json: the committed file is valid; the old format with a plans array is refused with a pointer to the change", () => {
  const book = readPlans(fs.readFileSync(path.join(SERVER_DIR, "plans.json"), "utf8"));
  assert.deepEqual(book, {
    currency: "HKD",
    free: { weeklyHours: 1.5, audioDays: 30 },
    payg: { ratePerHour: 4, monthlyCap: 118, topUpOptions: [50, 118, 236], minTopUp: 20, maxTopUp: 2000 },
    paid: { weeklyHours: 15 },
    term: { price: 398, ends: ["2026-12-23", "2027-05-28", "2027-12-22"], minDays: 28 },
    promo: { bonusHours: 3, newAccountDays: 14 },
    referral: { bonusHours: 1 },
    classReaders: 5
  });
  /* The first last day at least 28 days away. */
  assert.equal(termEndsOn(book, "2026-11-25"), "2026-12-23");
  assert.equal(termEndsOn(book, "2026-11-26"), "2027-05-28");
  assert.equal(termEndsOn(book, "2027-11-24"), "2027-12-22");
  assert.equal(termEndsOn(book, "2027-11-25"), null);
  assert.deepEqual(semesterOf(book, "2026-09-01"), { start: null, end: "2026-12-23" });
  assert.deepEqual(semesterOf(book, "2026-12-23"), { start: null, end: "2026-12-23" });
  assert.deepEqual(semesterOf(book, "2026-12-24"), { start: "2026-12-23", end: "2027-05-28" });
  assert.equal(semesterOf(book, "2027-12-23"), null);
  assert.equal(money("HKD", 98), "HK$98"); assert.equal(money("hkd", 12.5), "HK$12.50"); assert.equal(money("JPY", 500), "500 JPY");
  assert.equal(symbol("HKD"), "HK$");
  /* The day a pass ends and the instant it stops: the end of that day in Hong Kong. */
  assert.equal(termUntil("2026-12-23", "Asia/Hong_Kong"), "2026-12-23T16:00:00.000Z");
  assert.equal(termLastDay("2026-12-23T16:00:00.000Z", "Asia/Hong_Kong"), "2026-12-23");

  const ok = JSON.parse(fs.readFileSync(path.join(SERVER_DIR, "plans.json"), "utf8"));
  const bad = (change: (b: typeof ok) => void, why: RegExp) => { const b = structuredClone(ok); change(b); assert.throws(() => readPlans(JSON.stringify(b), "x.json"), why); };
  bad(b => { b.term.ends = ["2027-05-28", "2026-12-23"]; }, /term\.ends: .*in order/);
  bad(b => { b.term.ends = ["2026-12-32"]; }, /term\.ends\.0/);
  bad(b => { b.free.extra = 1; }, /free/);
  bad(b => { delete b.payg; }, /payg/);
  bad(b => { b.payg.minTopUp = 3000; }, /minTopUp/);
  /* The format before 2026-11-29 (plans and passes). */
  const old = { currency: "HKD", plans: [{ id: "free", name: "Free", dailyLiveMinutes: 90, lecturesPerMonth: 4, packsPerMonth: 1, audioDays: 30 }] };
  assert.throws(() => readPlans(JSON.stringify(old), "old.json"), /^Error: old\.json: the format changed on 2026-11-29.*docs\/superpowers\/specs\/2026-11-29-billing-design\.md/);
  assert.throws(() => readPlans("{", "x.json"), /x\.json is not valid JSON/);
  assert.throws(() => loadConfig({ PLANS_FILE: "missing-plans.json" }), /ENOENT/);
});
