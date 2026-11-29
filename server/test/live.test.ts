/* Live recording with ffmpeg, the speech-to-text service, the notes model and Catch me up stubbed: a browser sending
   chunks in order, out of order, twice and after a gap; the live transcript and its alerts; the daily limit; finishing
   (once, twice, from what was saved, after a failure); a lecture deleted while it records; Catch me up. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CatchUpReplySchema, ChunkReplySchema, DetailSchema, ErrorReplySchema, HomeSchema } from "../src/shapes";
import { chunkForm, fakeChunk, LIVE_WORDS, liveLecture, setup, StubMedia, uploadedLecture, type TestServer } from "./helpers";

const send = async (s: TestServer, token: string, id: string, seq: number | string, content = fakeChunk()) => {
  const r = await s.call("POST", `/lectures/${id}/chunks`, { token, body: chunkForm(content, seq) });
  if (r.status === 200) ChunkReplySchema.parse(r.body); else ErrorReplySchema.parse(r.body);
  return r;
};
const live = (s: TestServer) => setupLive(s);
function setupLive(s: TestServer) { s.stt.words = LIVE_WORDS; return s; }
const lines = (s: TestServer, id: string) => s.store.liveLines(id);

test("in order: each reply carries the lines of its round; a word cut by the window's end comes whole in the next round", async t => {
  const s = live(setup()); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token, { language: "en" });

  const r0 = await send(s, token, id, 0);
  assert.deepEqual(r0.body, { segments: [{ t: 1, text: "Good afternoon." }, { t: 6, text: "Today we cover elasticity." }], alerts: [] });
  /* "The midterm is on..." runs past 15 s: held back, heard again from 13 s with what follows. */
  const r1 = await send(s, token, id, 1);
  assert.deepEqual(r1.body.segments, [{ t: 13, text: "The midterm is on November 26." }, { t: 22, text: "Elasticity measures how much demand responds to price." }]);
  assert.deepEqual(r1.body.alerts, [{ t: 13, kind: "Midterm", text: "The midterm is on November 26." }]);
  const r2 = await send(s, token, id, 2);
  assert.deepEqual(r2.body, { segments: [{ t: 33, text: "Problem set two is due next Friday." }], alerts: [{ t: 33, kind: "Deadline", text: "Problem set two is due next Friday." }] });
  const r3 = await send(s, token, id, 3, fakeChunk(10));
  assert.deepEqual(r3.body.segments, [{ t: 50, text: "That is all." }]);

  assert.deepEqual(s.stt.windows, [[0, 15], [13, 30], [28, 45], [43, 55]]);
  const lec = s.store.lecture(id)!;
  assert.equal(lec.live_audio, 55); assert.equal(lec.status, "recording");
  /* Every window is paid for, the held tails included. */
  const liveCosts = s.store.costs().filter(c => c.stage === "live");
  assert.equal(liveCosts.length, 4); assert.equal(liveCosts.reduce((n, c) => n + c.audio_seconds!, 0), 15 + 17 + 17 + 12);
  /* Home counts the recording in progress toward today's minutes. */
  assert.equal(HomeSchema.parse((await s.call("GET", "/home", { token })).body).usage!.minutesToday, 1);

  /* End: the chunks become one recording. The notes are written from the live transcript; only the end that no round
     reached (53 to 55 s) is transcribed now, so the recording is paid for once, not twice. */
  assert.deepEqual((await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 56 } })).body, { status: "processing" });
  await s.pipeline.idle();
  const done = s.store.lecture(id)!;
  assert.equal(done.status, "ready"); assert.equal(done.duration, 55); assert.equal(done.client_duration, 56);
  /* The stub media copies what it converts, so audio.m4a holds the joined recording; the original went with the notes. */
  assert.equal(fs.readFileSync(s.files.path(id, "audio.m4a"), "utf8"), fakeChunk() + fakeChunk() + fakeChunk() + fakeChunk(10));
  assert.equal(s.files.exists(id, "recording"), false);
  assert.equal(fs.existsSync(s.files.chunkDir(id)), false);
  assert.equal((s.media as StubMedia).speech.at(-1)!.o!.fillGaps, true);
  assert.deepEqual(s.stt.windows.at(-1), [53, 55]);
  assert.equal(s.stt.calls, s.stt.windows.length);   // nothing is transcribed as a whole
  assert.deepEqual(s.store.costs().filter(c => c.stage === "stt").map(c => c.audio_seconds), [2]);
  const d = DetailSchema.parse((await s.call("GET", `/lectures/${id}`, { token })).body.detail);
  assert.ok(d.audio?.url);
  assert.deepEqual(s.notes.calls[0].input.lines, lines(s, id));
  assert.deepEqual(s.store.transcript(id), lines(s, id));
});

test("finish: the sentence held back at the end and the audio after the last round are transcribed once and joined", async t => {
  const s = setup(); t.after(() => s.close());
  s.stt.words = [{ text: "The", start: 9, end: 9.3 }, { text: "law", start: 9.3, end: 9.6 }, { text: "of", start: 9.6, end: 9.8 }, { text: "supply", start: 9.8, end: 10.4 },
    { text: "says", start: 10.4, end: 10.8 }, { text: "that", start: 10.8, end: 11.2 }, { text: "prices", start: 11.4, end: 12 }, { text: "rise.", start: 12.5, end: 14 }];
  const token = await s.signIn(), id = await liveLecture(s, token);
  assert.deepEqual((await send(s, token, id, 0)).body.segments, []);
  const from = s.store.lecture(id)!.live_from;
  assert.ok(s.store.lecture(id)!.live_held); assert.ok(from > 12 && from < 12.5);
  await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 15 } }); await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "ready");
  assert.deepEqual(s.stt.windows, [[0, 15], [from, 15]]);
  assert.deepEqual(s.notes.calls[0].input.lines, [{ t: 9, text: "The law of supply says that prices rise." }]);
});

test("after a long outage the live transcript skips ahead; what it skipped is transcribed after the recording ends", async t => {
  const s = live(setup()); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token);
  s.stt.error = new Error("stub-stt replied 503");
  for (let seq = 0; seq < 10; seq++) await send(s, token, id, seq);   // 150 s that could not be transcribed
  s.stt.error = null;
  await send(s, token, id, 10);   // 165 s: the live round takes only the last 30
  assert.deepEqual(s.stt.windows, [[135, 165]]);
  assert.deepEqual(lines(s, id), []);
  await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 165 } }); await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "ready");
  assert.deepEqual(s.stt.windows.slice(1), [[0, 135], [163, 165]]);
  assert.deepEqual(s.notes.calls[0].input.lines.map((x: { t: number }) => x.t), [1, 6, 13, 22, 33, 50]);
  assert.deepEqual(s.store.costs().filter(c => c.stage === "stt").map(c => c.audio_seconds), [135, 2]);
});

test("a sentence that runs past the end of a round is held back and sent whole with the next round", async t => {
  const s = setup(); t.after(() => s.close());
  s.stt.words = [{ text: "The", start: 9, end: 9.3 }, { text: "law", start: 9.3, end: 9.6 }, { text: "of", start: 9.6, end: 9.8 }, { text: "supply", start: 9.8, end: 10.4 },
    { text: "says", start: 10.4, end: 10.8 }, { text: "that", start: 10.8, end: 11.2 }, { text: "prices", start: 11.4, end: 12 }, { text: "rise.", start: 12.5, end: 14 },
    { text: "Next", start: 20, end: 20.5 }, { text: "topic.", start: 20.5, end: 22 }];
  const token = await s.signIn(), id = await liveLecture(s, token);
  assert.deepEqual((await send(s, token, id, 0)).body.segments, []);
  assert.ok(s.store.lecture(id)!.live_held);
  /* Catch me up still hears the sentence in progress. */
  await s.call("POST", `/lectures/${id}/catch-up`, { token });
  assert.deepEqual(s.catchUp.calls[0].lines, [{ t: 9, text: "The law of supply says that prices" }]);
  assert.deepEqual((await send(s, token, id, 1)).body.segments, [{ t: 9, text: "The law of supply says that prices rise." }, { t: 20, text: "Next topic." }]);
  assert.equal(s.store.lecture(id)!.live_held, null);
});

test("the simulated browser: out of order, twice, a gap, then a backlog sent at once", async t => {
  const s = live(setup()); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token);

  /* 1 before 0: kept, but nothing can be read without the first piece. */
  assert.deepEqual((await send(s, token, id, 1)).body, { segments: [], alerts: [] });
  assert.deepEqual(s.stt.windows, []);
  const r0 = await send(s, token, id, 0);
  assert.deepEqual(r0.body.segments.map((x: { t: number }) => x.t), [1, 6, 13, 22]);   // both pieces in one round
  assert.deepEqual(s.stt.windows, [[0, 30]]);

  /* 0 again, as if its reply had been lost: stored once, and the reply repeats what the first one carried. */
  const bytes = s.store.lecture(id)!.chunk_bytes;
  assert.deepEqual((await send(s, token, id, 0)).body, r0.body);
  assert.equal(s.store.lecture(id)!.chunk_bytes, bytes); assert.deepEqual(s.store.chunkSeqs(id), [0, 1]);
  assert.equal(lines(s, id).length, 4);

  /* 3 before 2: waits for 2. */
  assert.deepEqual((await send(s, token, id, 3)).body.segments, []);
  assert.deepEqual(s.stt.windows, [[0, 30]]);
  const r2 = await send(s, token, id, 2);
  assert.deepEqual(r2.body.segments, [{ t: 33, text: "Problem set two is due next Friday." }, { t: 50, text: "That is all." }]);

  /* Offline for a while, then a backlog: the round in progress takes what came first, the next one all the rest. */
  let release!: () => void; s.stt.gate = new Promise(r => { release = r; });
  const pending = [4, 5, 6].map(seq => send(s, token, id, seq));
  await new Promise(r => setTimeout(r, 20)); release(); s.stt.gate = null;
  const replies = await Promise.all(pending);
  await s.live.idle();
  assert.ok(replies.every(r => r.status === 200));
  assert.ok(s.stt.windows.length <= 4, `three chunks, at most two rounds: ${JSON.stringify(s.stt.windows)}`);
  assert.equal(s.store.lecture(id)!.live_audio, 105);
  /* The live transcript has no line twice. */
  const ts = lines(s, id).map(x => x.t);
  assert.deepEqual(ts, [...new Set(ts)]);
});

test("a reply waits for its round at most LIVE_REPLY_WAIT_MS; the late lines come with the next reply", async t => {
  const s = live(setup({ env: { LIVE_REPLY_WAIT_MS: "30" } })); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token);
  let release!: () => void; s.stt.gate = new Promise(r => { release = r; });
  assert.deepEqual((await send(s, token, id, 0)).body, { segments: [], alerts: [] });
  release(); s.stt.gate = null; await s.live.idle();
  const r1 = await send(s, token, id, 1);
  assert.deepEqual(r1.body.segments.map((x: { t: number }) => x.t), [1, 6, 13, 22]);
});

test("a failed round costs nothing more and is covered by the next one", async t => {
  const s = live(setup()); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token);
  s.stt.error = new Error("stub-stt replied 503");
  assert.deepEqual((await send(s, token, id, 0)).body.segments, []);
  assert.equal(s.store.lecture(id)!.live_from, 0); assert.equal(s.store.lecture(id)!.live_audio, 15);   // the audio still counts toward the limit
  s.stt.error = null;
  assert.deepEqual((await send(s, token, id, 1)).body.segments.map((x: { t: number }) => x.t), [1, 6, 13, 22]);
  assert.deepEqual(s.stt.windows, [[0, 30]]); assert.equal(s.stt.calls, 2);
  assert.equal(s.store.costs().filter(c => c.stage === "live").length, 1);   // a refused request is not logged as paid
});

test("deleted while recording: the round in progress saves nothing, later chunks are 404, no files are left", async t => {
  const s = live(setup({ env: { LIVE_REPLY_WAIT_MS: "20" } })); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token);
  let release!: () => void; s.stt.gate = new Promise(r => { release = r; });
  await send(s, token, id, 0);
  assert.equal((await s.call("DELETE", `/lectures/${id}`, { token })).status, 204);
  release(); await s.live.idle();
  assert.equal(s.store.db.prepare("SELECT COUNT(*) AS n FROM live_lines").get()!.n, 0);
  const late = await send(s, token, id, 1);
  assert.equal(late.status, 404);
  assert.equal(fs.existsSync(path.join(s.dir, "lectures", id)), false);
});

test("finish: refused without audio; idempotent; later chunks are 410 but a resent one is fine; notes from what was saved", async t => {
  const s = live(setup()); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token);
  const none = await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 30 } });
  assert.equal(none.status, 409); assert.equal(none.body.message, "Halfold did not receive any audio for this lecture. Delete it and record again.");
  /* Only a later piece, never the first: nothing can be read. */
  await send(s, token, id, 1);
  assert.equal((await s.call("POST", `/lectures/${id}/finish`, { token })).status, 409);
  await send(s, token, id, 0);

  /* The page was closed; later the student opens the lecture and picks "Make notes from what was saved" (duration 0). */
  let release!: () => void; s.stt.gate = new Promise(r => { release = r; });
  assert.deepEqual((await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 0 } })).body, { status: "processing" });
  assert.deepEqual((await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 0 } })).body, { status: "processing" });
  const late = await send(s, token, id, 2);
  assert.equal(late.status, 410); assert.match(late.body.message, /has ended/);
  assert.deepEqual((await send(s, token, id, 1)).body, { segments: [], alerts: [] });
  release(); await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "ready"); assert.equal(s.store.lecture(id)!.duration, 30);
  assert.equal(s.store.lecture(id)!.client_duration, null);   // 0 is not a length
  /* Nothing is transcribed as a whole: only the end the live round did not reach. */
  assert.equal(s.stt.calls, s.stt.windows.length);
  assert.deepEqual(s.stt.windows.at(-1), [28, 30]);
});

test("a chunk that never arrived: the recording is joined without it, and a failure is retried without joining again", async t => {
  const s = live(setup()); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token);
  for (const seq of [0, 1, 3]) await send(s, token, id, seq);
  s.stt.error = new Error("stub-stt replied 500");
  await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 60 } }); await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "failed");
  assert.equal(fs.readFileSync(s.files.path(id, "recording"), "utf8"), fakeChunk().repeat(3));
  s.stt.error = null;
  assert.deepEqual((await s.call("POST", `/lectures/${id}/retry`, { token })).body, { status: "processing" });
  await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "ready");
});

test("the week's free time running out: a warning near the end, an alert when it is used up; the rest is still recorded; a new recording is refused", async t => {
  const s = live(setup({ plans: p => { p.free.weeklyHours = 10 / 60; } })); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token);
  assert.deepEqual((await send(s, token, id, 0, fakeChunk(240))).body.alerts, []);
  const warned = await send(s, token, id, 1, fakeChunk(120));
  assert.deepEqual(warned.body.alerts, [{ t: 360, kind: "Recording", text: "About 4 minutes of this week's free recording time are left. Halfold still records this lecture to the end; the time past it comes off next week's free time." }]);
  assert.deepEqual((await send(s, token, id, 2, fakeChunk(60))).body.alerts, []);   // warned once
  const reached = await send(s, token, id, 3, fakeChunk(180));
  assert.deepEqual(reached.body.alerts, [{ t: 600, kind: "Recording", text: "This week's free recording time is used up. Halfold still records this lecture to the end and writes its notes; the time past it comes off next week's free time." }]);
  /* Not stopped: the next pieces are saved, and no alert comes again. */
  const more = await send(s, token, id, 4, fakeChunk(15));
  assert.equal(more.status, 200); assert.deepEqual(more.body.alerts, []);
  assert.deepEqual(s.store.chunkSeqs(id), [0, 1, 2, 3, 4]);
  assert.equal(s.store.lecture(id)!.live_limit, 3);
  /* The recording in progress counts: a second one cannot start, on this device or another. */
  const course = s.store.lecture(id)!.course_id;
  const second = await s.call("POST", "/lectures", { token, json: { courseId: course, title: "Again", language: "en", source: "record" } });
  assert.equal(second.status, 402); assert.equal(ErrorReplySchema.parse(second.body).reason, "free_quota");
  /* Ending the recording writes the notes from all of it; the 15 seconds past the free time are owed to next week. */
  await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 616 } }); await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "ready"); assert.equal(s.store.lecture(id)!.duration, 615);
  const u = s.store.usage(id)!;
  assert.deepEqual([u.seconds, u.free_seconds, u.debt_seconds], [615, 600, 15]);
});

test("paid time while recording: a warning and an alert at the 15 hours a week, and at the end of the balance", async t => {
  const s = live(setup({ plans: p => { p.paid.weeklyHours = 10 / 60; } })); t.after(() => s.close());
  const token = await s.signIn(), me = s.store.userByCode("CODE-A")!.id;
  s.store.setBillingState(me, { term_until: new Date(Date.now() + 30 * 86400_000).toISOString() });
  const id = await liveLecture(s, token);
  assert.deepEqual((await send(s, token, id, 0, fakeChunk(360))).body.alerts.map((a: { text: string }) => a.text),
    ["About 4 minutes are left of the 0.17 hours a week you can record. Halfold still records this lecture to the end."]);
  assert.deepEqual((await send(s, token, id, 1, fakeChunk(240))).body.alerts.map((a: { text: string }) => a.text),
    ["You have recorded the 0.17 hours a week that paid plans allow. Halfold still records this lecture to the end and writes its notes; new lectures can start again on Monday."]);
  assert.equal((await send(s, token, id, 2, fakeChunk(15))).status, 200);

  /* Pay as you go with HK$1 on the balance (15 minutes at HK$4 an hour) after the week's free time (none here). */
  const b = setup({ plans: p => { p.free.weeklyHours = 0; } }); b.stt.words = LIVE_WORDS; t.after(() => b.close());
  const bt = await b.signIn(), bid = b.store.userByCode("CODE-A")!.id;
  b.store.setBillingState(bid, { payg_on: 1 });
  b.store.addMoney({ user_id: bid, kind: "topup", cents: 100, ref: "cs_test" });
  const lec = await liveLecture(b, bt);
  assert.deepEqual((await send(b, bt, lec, 0, fakeChunk(660))).body.alerts.map((a: { text: string }) => a.text),
    ["About 4 minutes of recording are left on your balance. Halfold still records this lecture to the end; once the balance runs out, the rest comes off next week's free time."]);
  assert.deepEqual((await send(b, bt, lec, 1, fakeChunk(300))).body.alerts.map((a: { text: string }) => a.text),
    ["Your balance has run out. Halfold still records this lecture to the end and writes its notes; the rest comes off next week's free time. Add money to your balance before your next lecture."]);
});

test("the weekly hours while recording a course for the class: told as such to a student on the free plan, and not that it is paid for", async t => {
  const s = live(setup({ plans: p => {
    p.paid.weeklyHours = 10 / 60;
    const d = new Date().toISOString().slice(0, 10), later = (n: number) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);
    p.term.ends = [later(60), later(200)];
  } })); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token), courseId = s.store.lecture(id)!.course_id;
  for (let i = 1; i <= s.config.plans.classReaders; i++) s.billing.readerCame(courseId, s.store.addInviteCode("R" + i, "Reader").id);
  assert.equal(s.billing.classFree(courseId).free, true);
  await send(s, token, id, 0, fakeChunk(360));
  assert.deepEqual((await send(s, token, id, 1, fakeChunk(240))).body.alerts.map((a: { text: string }) => a.text),
    ["You have recorded the 0.17 hours a week Halfold allows, courses you record for your class included. Halfold still records this lecture to the end and writes its notes, free like the rest of this course; new lectures can start again on Monday."]);
  /* A new lecture in that course is refused with the same words. */
  const r = await s.call("POST", "/lectures", { token, json: { courseId, title: "Next", language: "en", source: "record" } });
  assert.equal(r.status, 429); assert.equal(ErrorReplySchema.parse(r.body).reason, "weekly_cap");
  assert.match(ErrorReplySchema.parse(r.body).message, /^You have recorded the 0\.17 hours a week Halfold allows, courses you record for your class included\. Recording is back on Monday /);
});

test("chunks: bad requests, someone else's lecture, an upload lecture, a piece too big, a recording too big", async t => {
  const s = live(setup({ env: { MAX_CHUNK_MB: "0.001", MAX_UPLOAD_MB: "0.0001" } })); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token);
  for (const seq of ["", "x", "-1", "1.5", "1234567"]) assert.equal((await send(s, token, id, seq)).status, 400, `seq ${JSON.stringify(seq)}`);
  const noAudio = new FormData(); noAudio.append("seq", "0");
  assert.equal((await s.call("POST", `/lectures/${id}/chunks`, { token, body: noAudio })).status, 400);
  assert.equal((await send(s, await s.signIn("CODE-B"), id, 0)).status, 404);
  assert.equal((await send(s, token, "lec-missing", 0)).status, 404);
  const big = await send(s, token, id, 0, "FAKEAUDIO:15\n" + "x".repeat(2000));
  assert.equal(big.status, 413);
  /* MAX_UPLOAD_MB also caps a live recording: the piece that would pass it is refused with 410 (stop sending). */
  assert.equal((await send(s, token, id, 0, fakeChunk(15) + "y".repeat(80))).status, 200);
  const over = await send(s, token, id, 1, fakeChunk(15) + "z".repeat(80));
  assert.equal(over.status, 410); assert.equal(s.store.lecture(id)!.live_limit, 2);
  /* A live lecture takes no uploaded file, and an upload lecture takes no chunks. */
  const up = await uploadedLecture(s, token);
  assert.equal((await send(s, token, up, 0)).status, 409);
  assert.equal((await s.call("POST", `/lectures/${id}/recording`, { token, body: chunkForm("FAKEAUDIO", 0) })).status, 409);
  /* Nothing half-received is left behind. */
  assert.deepEqual(fs.readdirSync(path.join(s.dir, "tmp")), []);
});

test("LIVE_TRANSCRIPT=off: chunks are kept and counted, nothing is transcribed live, Catch me up is not offered", async t => {
  const s = live(setup({ env: { LIVE_TRANSCRIPT: "off" } })); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token);
  for (const seq of [0, 1, 2]) assert.deepEqual((await send(s, token, id, seq)).body, { segments: [], alerts: [] });
  assert.deepEqual(s.stt.windows, []); assert.equal(s.store.lecture(id)!.live_audio, 45);
  /* Each measurement reads only what is new. */
  assert.deepEqual((s.media as StubMedia).cuts.map(c => c.from), [0, 15, 30]);
  assert.equal((await s.call("POST", `/lectures/${id}/catch-up`, { token })).status, 501);
  /* No live transcript to write the notes from: the whole recording is transcribed once, after it ends. */
  await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 45 } }); await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "ready");
  assert.deepEqual(s.stt.windows, [[0, 45]]);
  assert.equal(s.notes.calls[0].input.lines[0].text, "Good afternoon.");
});

test("Catch me up: nothing yet; the last five minutes; the model failing; not for an upload", async t => {
  const s = live(setup()); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token, { language: "en-yue" });
  const empty = await s.call("POST", `/lectures/${id}/catch-up`, { token });
  assert.deepEqual(CatchUpReplySchema.parse(empty.body), { points: ["Nothing has been said yet that Halfold can sum up. Try again in a minute."] });
  assert.equal(s.catchUp.calls.length, 0);

  for (const seq of [0, 1, 2]) await send(s, token, id, seq);
  const r = await s.call("POST", `/lectures/${id}/catch-up`, { token });
  assert.deepEqual(CatchUpReplySchema.parse(r.body).points, ["Elasticity measures how much demand responds to price.", "Problem set two is due next Friday."]);
  const input = s.catchUp.calls[0];
  assert.equal(input.language, "en-yue"); assert.equal(input.courseCode, "ECON 1001"); assert.equal(input.title, "Week 10");
  assert.deepEqual(input.lines.map(l => l.t), [1, 6, 13, 22, 33]);
  const cost = s.store.costs().filter(c => c.stage === "catchup");
  assert.equal(cost.length, 1); assert.equal(cost[0].input_tokens, 1200); assert.equal(JSON.parse(cost[0].meta_json!).completed, true);

  /* Only the last five minutes go to the model. */
  s.store.db.prepare("INSERT INTO live_lines (lecture_id, t, text) VALUES (?, ?, ?)").run(id, 400, "Much later.");
  await s.call("POST", `/lectures/${id}/catch-up`, { token });
  assert.deepEqual(s.catchUp.calls[1].lines.map(l => l.t), [400]);

  s.catchUp.replies.push(new Error("the reply had no points"));
  const failed = await s.call("POST", `/lectures/${id}/catch-up`, { token });
  assert.equal(failed.status, 502); assert.equal(failed.body.message, "Halfold could not sum up the last few minutes just now. Try again in a moment.");
  assert.equal(s.store.costs().filter(c => c.stage === "catchup").length, 3);   // paid for even when unusable

  const up = await uploadedLecture(s, token);
  assert.equal((await s.call("POST", `/lectures/${up}/catch-up`, { token })).status, 409);
  assert.equal((await s.call("POST", `/lectures/${id}/catch-up`, { token: await s.signIn("CODE-B") })).status, 404);
});

test("finish joins the pieces in order into one recording, without piling up listeners (12 pieces, more than the 10 Node warns at)", async t => {
  const s = live(setup()); t.after(() => s.close());
  const warned: string[] = [], onWarning = (w: Error) => { warned.push(w.name); };
  process.on("warning", onWarning); t.after(() => { process.off("warning", onWarning); });
  const token = await s.signIn(), id = await liveLecture(s, token);
  for (let seq = 0; seq < 12; seq++) assert.equal((await send(s, token, id, seq, fakeChunk(5))).status, 200);
  await s.call("POST", `/lectures/${id}/finish`, { token, json: { duration: 60 } }); await s.pipeline.idle();
  assert.equal(s.store.lecture(id)!.status, "ready");
  /* The stub media copies what it converts, so audio.m4a holds the joined recording; the original went with the notes. */
  assert.equal(fs.readFileSync(s.files.path(id, "audio.m4a"), "utf8"), fakeChunk(5).repeat(12), "every piece, in order, once");
  assert.equal(s.files.exists(id, "recording"), false);
  assert.equal(fs.existsSync(s.files.chunkDir(id)), false, "the pieces are removed");
  await new Promise(r => setImmediate(r));
  assert.deepEqual(warned.filter(w => w === "MaxListenersExceededWarning"), []);
});

