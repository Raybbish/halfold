/* Billing by weekly free time (2026-11-29, docs/superpowers/specs/2026-11-29-billing-design.md) with plans.json as
   committed: GET /home billing, what a lecture uses and in which week, what is refused (402 and 429 with a reason),
   GET /plans, how long recordings are kept, and plans.json itself. Buying the semester pass and topping up a balance
   are not here yet: POST /checkout answers 501. Time is moved by changing lectures.created_at / media_at in the
   database and by passing `at` to Billing. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ErrorReplySchema, HomeSchema, PlansSchema } from "../src/shapes";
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
    classReaders: 5, classFree: [], promo: { applied: null, bonusSeconds: 10800 }, referral: null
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

test("GET /plans: two cards, Free and Semester pass", async t => {
  const s = setup({ realPlans: true }); t.after(() => s.close());
  const token = await s.signIn(), me = uid(s), ends = termEndsOn(s.config.plans, today(s));
  const on = ends ? shortDate(ends, true) : "";
  const term = (day: string) => ({ id: "term", name: "Semester pass", priceText: `HK$398 until ${day}`, features: [
    `Every class until ${day}, without using free time`, "Up to 15 hours of recording a week", "Recordings kept for good while it runs",
    "Pay once by card, Alipay or WeChat Pay. Does not renew."] });
  const free = { id: "free", name: "Free", priceText: "Free", features: ["1.5 hours of recording a week, back to full every Monday",
    "Then pay as you go: HK$4 an hour, at most HK$118 a month", "Recordings kept for 30 days"] };
  assert.deepEqual(await plansOf(s, token), { current: "free", plans: [free, term(on)] });
  /* On the pass: it is "Your plan", until the student's own last day. */
  const until = addDays(today(s), 45);
  s.store.setBillingState(me, { term_until: termUntil(until, s.config.timezone) });
  assert.deepEqual(await plansOf(s, token), { current: "term", plans: [free, term(shortDate(until, true))] });
  /* Pay as you go is still the free card. */
  s.store.setBillingState(me, { term_until: null, payg_on: 1 });
  assert.equal((await plansOf(s, token)).current, "free");

  /* POST /checkout: the semester pass is not on sale yet; nothing else is a plan. */
  const choose = (planId: unknown) => s.call("POST", "/checkout", { token, json: { planId } });
  const pass = await choose("term");
  assert.equal(pass.status, 501); assert.equal(isError(pass).message, "Semester passes are not on sale yet.");
  for (const id of ["free", "plus-month", "payg"]) assert.equal((await choose(id)).status, 404, id);
  assert.equal((await s.call("POST", "/checkout", { token, json: {} })).status, 400);
  assert.equal(s.payments.requests.length, 0);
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
  /* Pay as you go on: for good again; turned off a day ago: 30 days from then, the later of the two. */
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
