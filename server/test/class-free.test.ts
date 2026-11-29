/* Billing: a course is free to record once classReaders classmates have read the student's shared notes (spec "替全班录音").
   Time is moved by passing `at` to Billing and by giving readers their own `at`. The semesters are 60, 200 and 340 days
   away whatever day the tests run (semesters): the committed term.ends run out. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { HomeSchema, SharedReplySchema } from "../src/shapes";
import { addDays } from "../src/audio";
import { localDate } from "../src/time";
import { anotherRecording, fileForm, readyLecture, setup, type TestServer } from "./helpers";

const DAY = 86400_000;
function semesters(t: { after: (fn: () => unknown) => void }) {
  const s = setup({ realPlans: true, plans: p => { const d = localDate(new Date(), "Asia/Hong_Kong"); p.term.ends = [addDays(d, 60), addDays(d, 200), addDays(d, 340)]; } });
  t.after(() => s.close());
  return s;
}
const lasting = (s: TestServer, seconds: number) => { (s.media as any).duration = seconds; };
const uid = (s: TestServer, code = "CODE-A") => s.store.userByCode(code)!.id;
const shareIdOf = async (s: TestServer, token: string, lecture: string) => ((await s.call("POST", `/lectures/${lecture}/share`, { token })).body.url as string).split("#/s/")[1];
/* n more classmates, each with an account of their own and a token. */
async function classmates(s: TestServer, n: number, from = 1) {
  const out: { id: string; token: string }[] = [];
  for (let i = from; i < from + n; i++) { s.store.addInviteCode("R" + i, "Reader " + i); out.push({ id: uid(s, "R" + i), token: await s.signIn("R" + i) }); }
  return out;
}
const home = async (s: TestServer, token: string) => HomeSchema.parse((await s.call("GET", "/home", { token })).body);

test("class-free: 5 signed-in classmates who opened or saved the shared notes make the course free until the semester ends", async t => {
  const s = semesters(t);
  const token = await s.signIn("CODE-A", "Ann Lee"), lec = await readyLecture(s, token), courseId = s.store.lecture(lec)!.course_id;
  const share = await shareIdOf(s, token, lec), r = await classmates(s, 5);
  const end = s.config.plans.term.ends.find(d => d >= localDate(new Date(), s.config.timezone))!;
  assert.deepEqual(s.billing.classFree(courseId), { readers: 0, free: false, until: null });
  for (const x of r.slice(0, 3)) assert.equal((await s.call("GET", `/shared/${share}`, { token: x.token })).status, 200);
  assert.equal((await s.call("POST", `/shared/${share}/save`, { token: r[3].token })).status, 200);
  assert.deepEqual(s.billing.classFree(courseId), { readers: 4, free: false, until: null });
  await s.call("GET", `/shared/${share}`, { token: r[4].token });
  assert.deepEqual(s.billing.classFree(courseId), { readers: 5, free: true, until: end });
  /* Still free on the semester's last day, not the day after (the next semester counts its own readers). */
  assert.equal(s.billing.classFree(courseId, new Date(Date.parse(end + "T12:00:00+08:00"))).free, true);
  assert.equal(s.billing.classFree(courseId, new Date(Date.parse(end + "T12:00:00+08:00") + DAY)).free, false);
});

test("class-free: the owner, readers without a token, and the same reader twice do not count; a bad token is read as no token", async t => {
  const s = semesters(t);
  const token = await s.signIn("CODE-A", "Ann Lee"), lec = await readyLecture(s, token), courseId = s.store.lecture(lec)!.course_id;
  const share = await shareIdOf(s, token, lec), [a, b] = await classmates(s, 2);
  await s.call("GET", `/shared/${share}`, { token });   // the owner
  await s.call("GET", `/shared/${share}`);              // no token
  assert.equal((await s.call("GET", `/shared/${share}`, { token: "not-a-token" })).status, 200);
  assert.equal((await s.call("GET", `/shared/${share}`, { headers: { Authorization: "Basic abc" } })).status, 200);
  assert.equal(s.billing.classFree(courseId).readers, 0);
  await s.call("GET", `/shared/${share}`, { token: a.token }); await s.call("GET", `/shared/${share}`, { token: a.token });
  await s.call("POST", `/shared/${share}/save`, { token: a.token });
  assert.equal(s.billing.classFree(courseId).readers, 1);
  /* An expired session is no token either. */
  s.store.db.prepare("UPDATE sessions SET last_used = ?, created_at = ? WHERE user_id = ?").run("2020-01-01T00:00:00Z", "2020-01-01T00:00:00Z", b.id);
  assert.equal((await s.call("GET", `/shared/${share}`, { token: b.token })).status, 200);
  assert.equal(s.billing.classFree(courseId).readers, 1);
  /* The owner saving their own lecture does not count either. */
  await s.call("POST", `/shared/${share}/save`, { token });
  assert.equal(s.billing.classFree(courseId).readers, 1);
});

test("class-free: lectures of that course use no free time and no balance but count for the 15 hours a week", async t => {
  const s = semesters(t);
  const token = await s.signIn("CODE-A", "Ann Lee"), me = uid(s);
  lasting(s, 3600);
  const lec = await readyLecture(s, token), courseId = s.store.lecture(lec)!.course_id, share = await shareIdOf(s, token, lec);
  assert.equal(s.store.usage(lec)!.covered, "free");
  for (const x of await classmates(s, 5)) await s.call("GET", `/shared/${share}`, { token: x.token });
  const free0 = (await home(s, token)).billing!.free.leftSeconds;
  const second = await readyLecture(s, token, { courseId });
  const u = s.store.usage(second)!;
  assert.deepEqual([u.covered, u.free_seconds, u.bonus_seconds, u.paid_seconds, u.debt_seconds, u.amount_cents], ["class", 0, 0, 0, 0, 0]);
  assert.equal((await home(s, token)).billing!.free.leftSeconds, free0);
  /* It counts for the weekly 15 hours: past them, even a free course is refused (429), a course of someone else's is too. */
  assert.equal((await home(s, token)).billing!.paid.usedSeconds, 7200);
  s.store.putUsage({ ...u, lecture_id: "old", seconds: 15 * 3600, free_seconds: 0, covered: "class" });
  const r = await s.call("POST", "/lectures", { token, json: { courseId, title: "More", language: "en", source: "upload" } });
  assert.equal(r.status, 429); assert.equal(r.body.reason, "weekly_cap");
  assert.ok(me);
});

test("class-free: a lecture of that course still being recorded or written does not lower free.leftSeconds", async t => {
  const s = semesters(t);
  const token = await s.signIn("CODE-A", "Ann Lee");
  lasting(s, 3600);
  const lec = await readyLecture(s, token), courseId = s.store.lecture(lec)!.course_id, share = await shareIdOf(s, token, lec);
  for (const x of await classmates(s, 5)) await s.call("GET", `/shared/${share}`, { token: x.token });
  assert.equal((await home(s, token)).billing!.free.leftSeconds, 1800);
  /* Two hours in the free course: its file is here, its notes not written yet. */
  const long = (await s.call("POST", "/lectures", { token, json: { courseId, title: "Long", language: "en", source: "upload" } })).body.id;
  s.store.db.prepare("UPDATE lectures SET client_duration = 7200, media_at = ? WHERE id = ?").run(new Date().toISOString(), long);
  const b = (await home(s, token)).billing!;
  assert.deepEqual([b.free.leftSeconds, b.paid.usedSeconds], [1800, 3600 + 7200], "free time untouched; the 15 hours a week still count it");
  /* So another course still has the week's free time to start a lecture with. */
  const other = (await s.call("POST", "/courses", { token, json: { code: "MATH 1", name: "" } })).body.id;
  assert.equal((await s.call("POST", "/lectures", { token, json: { courseId: other, title: "Next", language: "en", source: "upload" } })).status, 200);
});

test("class-free: the reader that makes a course free, and each lecture counted free for its class, write one [billing] line", async t => {
  const s = semesters(t), lines: string[] = [];
  t.mock.method(console, "log", (...a: unknown[]) => { lines.push(a.join(" ")); });
  const billingLines = () => lines.filter(l => l.startsWith("[billing]"));
  const token = await s.signIn("CODE-A", "Ann Lee"), me = uid(s), lec = await readyLecture(s, token), courseId = s.store.lecture(lec)!.course_id;
  const share = await shareIdOf(s, token, lec), rs = await classmates(s, 6), end = s.config.plans.term.ends[0];
  for (const x of rs.slice(0, 4)) await s.call("GET", `/shared/${share}`, { token: x.token });
  assert.deepEqual(billingLines(), []);
  await s.call("GET", `/shared/${share}`, { token: rs[4].token });
  await s.call("GET", `/shared/${share}`, { token: rs[5].token });   // the sixth: already free, nothing more to say
  await s.call("GET", `/shared/${share}`, { token: rs[4].token });   // the fifth again: counted once
  assert.deepEqual(billingLines(), [`[billing] course ${courseId} of student ${me} has 5 class readers this semester (the last: ${rs[4].id}): free to record until ${end}`]);
  lines.length = 0;
  lasting(s, 1800);
  const second = await readyLecture(s, token, { courseId });
  assert.deepEqual(billingLines(), [`[billing] lecture ${second} of student ${me} (course ${courseId}) counted free for its class: 1800 s`]);
});

test("class-free: readers are counted again each semester", async t => {
  const s = semesters(t);
  const token = await s.signIn("CODE-A", "Ann Lee"), lec = await readyLecture(s, token), courseId = s.store.lecture(lec)!.course_id;
  const [e1, e2] = s.config.plans.term.ends, rs = await classmates(s, 6);
  const last = (d: string) => new Date(Date.parse(d + "T12:00:00+08:00"));
  /* Five readers in the first semester, the sixth on the first day of the next. */
  rs.slice(0, 5).forEach((x, i) => s.billing.readerCame(courseId, x.id, new Date(last(e1).getTime() - (5 - i) * DAY)));
  s.billing.readerCame(courseId, rs[5].id, new Date(last(e1).getTime() + DAY));
  assert.deepEqual(s.billing.classFree(courseId, last(e1)), { readers: 5, free: true, until: e1 });
  assert.deepEqual(s.billing.classFree(courseId, new Date(last(e1).getTime() + DAY)), { readers: 1, free: false, until: null });
  /* Free from the day the fifth arrived: not before. */
  assert.equal(s.billing.classFree(courseId, new Date(last(e1).getTime() - 2 * DAY)).free, false);
  assert.equal(s.billing.classFree(courseId, new Date(last(e1).getTime() - 1 * DAY)).free, true);
  /* A lecture recorded in the next semester is not free; one recorded in this semester's last days is. */
  s.store.db.prepare("UPDATE lectures SET media_at = ? WHERE id = ?").run(new Date(last(e1).getTime() + DAY).toISOString(), lec);
  s.billing.counted(lec); assert.notEqual(s.store.usage(lec)!.covered, "class");
  s.store.db.prepare("UPDATE lectures SET media_at = ? WHERE id = ?").run(last(e1).toISOString(), lec);
  s.billing.counted(lec); assert.equal(s.store.usage(lec)!.covered, "class");
  assert.ok(e2 > e1);
});

test("class-free: classmates who read in one semester and come back in the next count again", async t => {
  const s = semesters(t);
  const token = await s.signIn("CODE-A", "Ann Lee"), lec = await readyLecture(s, token), courseId = s.store.lecture(lec)!.course_id;
  const [e1, e2] = s.config.plans.term.ends, rs = await classmates(s, 5);
  const day = (d: string, plus = 0) => new Date(Date.parse(d + "T12:00:00+08:00") + plus * DAY);
  for (const x of rs) s.billing.readerCame(courseId, x.id, day(e1, -3));
  assert.equal(s.billing.classFree(courseId, day(e1)).free, true);
  assert.equal(s.billing.classFree(courseId, day(e1, 1)).readers, 0);
  /* The same five accounts open the notes again next semester: counted again, once each, free until that semester ends. */
  for (const x of rs) { s.billing.readerCame(courseId, x.id, day(e1, 5)); s.billing.readerCame(courseId, x.id, day(e1, 6)); }
  assert.deepEqual(s.billing.classFree(courseId, day(e1, 6)), { readers: 5, free: true, until: e2 });
  assert.equal(s.billing.classFree(courseId, day(e1, 4)).free, false);
  /* A visit on a day with no semester in plans.json records nothing. */
  const late = day(s.config.plans.term.ends.at(-1)!, 3);
  s.billing.readerCame(courseId, rs[0].id, late);
  assert.equal(s.store.db.prepare("SELECT COUNT(*) AS n FROM class_readers WHERE at >= ?").get(late.toISOString().slice(0, 10))!.n, 0);
});

test("class-free: the shared reply is the same with and without a token, and names no readers", async t => {
  const s = semesters(t);
  const token = await s.signIn("CODE-A", "Ann Lee"), lec = await readyLecture(s, token), share = await shareIdOf(s, token, lec), [a] = await classmates(s, 1);
  const without = await s.call("GET", `/shared/${share}`), withToken = await s.call("GET", `/shared/${share}`, { token: a.token });
  assert.equal(withToken.status, 200); assert.equal(withToken.text, without.text);
  SharedReplySchema.parse(withToken.body);
  assert.equal(s.billing.classFree(s.store.lecture(lec)!.course_id).readers, 1);
  assert.ok(!/reader/i.test(without.text));
  void anotherRecording; void fileForm; void addDays;
});

test("GET /home billing.classFree: each course the student shared, with readers and needed", async t => {
  const s = semesters(t);
  const token = await s.signIn("CODE-A", "Ann Lee"), lec = await readyLecture(s, token), courseId = s.store.lecture(lec)!.course_id;
  const other = (await s.call("POST", "/courses", { token, json: { code: "MATH 1", name: "" } })).body.id;
  await readyLecture(s, token, { courseId: other });   // never shared: not listed
  assert.deepEqual((await home(s, token)).billing!.classFree, []);
  const share = await shareIdOf(s, token, lec), rs = await classmates(s, 5);
  for (const x of rs.slice(0, 2)) await s.call("GET", `/shared/${share}`, { token: x.token });
  assert.deepEqual((await home(s, token)).billing!.classFree, [{ courseId, code: "ECON 1001", readers: 2, needed: 5, free: false }]);
  for (const x of rs.slice(2)) await s.call("GET", `/shared/${share}`, { token: x.token });
  assert.deepEqual((await home(s, token)).billing!.classFree, [{ courseId, code: "ECON 1001", readers: 5, needed: 5, free: true }]);
  /* A classmate who has not shared anything sees none. */
  assert.deepEqual((await home(s, rs[0].token)).billing!.classFree, []);
});
