/* GET /search?find=1 (API-CHANGES.md section 18): the "find in notes" page (#/find, #/find/<course>). Points (their
   text and Chinese explanation), topic titles and lines of the transcript, each with its kind and its place; one course
   or all of them; Simplified and Traditional find each other; at most 6 places a lecture (n counts them all) and 80
   lectures. Without find=1 the reply is the one of section 4, as before (search.test.ts). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SearchReplySchema } from "../src/shapes";
import { fileForm, readyLecture, setup, type TestServer } from "./helpers";

const finder = (s: TestServer, token: string) => async (q: string, course?: string) => {
  const r = await s.call("GET", "/search?find=1&q=" + encodeURIComponent(q) + (course ? "&course=" + encodeURIComponent(course) : ""), { token });
  assert.equal(r.status, 200, r.text);
  const found = SearchReplySchema.parse(r.body);
  assert.ok(found.lectures, "the reply of find=1 lists the lectures");
  return { ...found, lectures: found.lectures };
};
/* The ids of a lecture's points, by section and place. */
const pointIds = async (s: TestServer, token: string, lecture: string) =>
  ((await s.call("GET", `/lectures/${lecture}`, { token })).body.detail.sections as { points: { id: string }[] }[]).map(x => x.points.map(p => p.id));
const newCourse = async (s: TestServer, token: string, code: string) => (await s.call("POST", "/courses", { token, json: { code, name: code } })).body.id as string;

const COST = "Opportunity cost is the next best thing you give up.", MIDTERM = "The midterm is on 26 November.";
const COST_SAID = "機會成本 opportunity cost.", MIDTERM_SAID = "The midterm is on November 26.";
const COST_HANS = "机会成本是你放弃的次佳选择。", COST_HANT = "機會成本是你放棄的次佳選擇。";

test("GET /search?find=1: notes, topic titles and what was said, newest lecture first, each with its place", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), find = finder(s, token);
  const older = await readyLecture(s, token, { title: "Week 9" }), newer = await readyLecture(s, token, { title: "Week 10", slides: true });
  const oid = await pointIds(s, token, older), nid = await pointIds(s, token, newer);

  /* Every word, in any order and any case. In a lecture: the topics, then the notes in their order, then the transcript. */
  const cost = await find("COST opportunity");
  assert.deepEqual(cost.lectures, [{ lecture: newer, n: 3 }, { lecture: older, n: 3 }]);
  assert.deepEqual(cost.results, [newer, older].map((lecture, i) => [
    { lecture, kind: "topic", text: "Opportunity cost", t: 200, section: 1 },
    { lecture, kind: "note", text: COST, t: 252, section: 1, index: 0, id: [nid, oid][i][1][0], off: false, mine: false, star: false },
    { lecture, kind: "said", text: COST_SAID, t: 250 }
  ]).flat());
  assert.equal(cost.more, undefined);
  assert.deepEqual(await find("opportunity cost"), cost);

  /* "off": said in class but not on the slides (only a lecture with slides has it). */
  assert.deepEqual((await find("midterm")).results, [
    { lecture: newer, kind: "note", text: MIDTERM, t: 18, section: 0, index: 0, id: nid[0][0], off: true, mine: false, star: false },
    { lecture: newer, kind: "said", text: MIDTERM_SAID, t: 18 },
    { lecture: older, kind: "note", text: MIDTERM, t: 18, section: 0, index: 0, id: oid[0][0], off: false, mine: false, star: false },
    { lecture: older, kind: "said", text: MIDTERM_SAID, t: 18 }
  ]);
  assert.deepEqual(await find("midterm sunk"), { results: [], lectures: [] });
  assert.deepEqual(await find("   "), { results: [], lectures: [] });
  assert.deepEqual((await s.call("GET", "/search?find=1", { token })).body, { results: [], lectures: [] });

  /* The notes as the student has them now: a star, their own points (with and without a time), edited text, deletions. */
  assert.equal((await s.call("PATCH", `/lectures/${older}/points`, { token, json: { section: 1, index: 0, star: true } })).status, 200);
  const mine = (await s.call("POST", `/lectures/${older}/points`, { token, json: { section: 1, text: "Opportunity cost of my Saturday shift." } })).body;
  const heard = (await s.call("POST", `/lectures/${older}/points`, { token, json: { section: 1, index: 0, text: "Ask about opportunity cost in the tutorial.", t: 240 } })).body;
  assert.deepEqual((await find("opportunity cost")).results.filter(h => h.lecture === older && h.kind === "note"), [
    { lecture: older, kind: "note", text: "Ask about opportunity cost in the tutorial.", t: 240, section: 1, index: 0, id: heard.id, off: false, mine: true, star: false },
    { lecture: older, kind: "note", text: COST, t: 252, section: 1, index: 1, id: oid[1][0], off: false, mine: false, star: true },
    { lecture: older, kind: "note", text: "Opportunity cost of my Saturday shift.", t: null, section: 1, index: 2, id: mine.id, off: false, mine: true, star: false }
  ]);
  await s.call("PATCH", `/lectures/${older}/points`, { token, json: { section: 0, index: 0, text: "The midterm moved to 3 December." } });
  assert.deepEqual((await find("december")).results.map(h => [h.lecture, h.kind, h.text]), [[older, "note", "The midterm moved to 3 December."]]);
  /* The transcript is what was said: it does not change with the notes. */
  assert.deepEqual((await find("26 november")).lectures, [{ lecture: newer, n: 2 }, { lecture: older, n: 1 }]);
  await s.call("DELETE", `/lectures/${older}/points`, { token, json: { section: 1, index: 2 } });
  assert.deepEqual((await find("saturday")).results, []);
  await s.call("DELETE", `/lectures/${newer}`, { token });
  assert.deepEqual((await find("opportunity")).lectures.map(l => l.lecture), [older]);

  /* Signing in is needed. */
  assert.equal((await s.call("GET", "/search?find=1&q=cost")).status, 401);
});

test("GET /search?find=1: Simplified and Traditional find each other, in notes, explanations, topics, titles and the transcript", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), find = finder(s, token);
  const id = await readyLecture(s, token, { title: "經濟學 Week 9" }), ids = await pointIds(s, token, id);

  /* The explanation is in the reply when a word was found in it; the transcript line is in Traditional. */
  const hans = await find("机会成本");
  assert.deepEqual(hans.results, [
    { lecture: id, kind: "note", text: COST, t: 252, section: 1, index: 0, id: ids[1][0], zhHans: COST_HANS, zhHant: COST_HANT, off: false, mine: false, star: false },
    { lecture: id, kind: "said", text: COST_SAID, t: 250 }
  ]);
  assert.deepEqual(await find("機會成本"), hans);
  assert.deepEqual(await find("次佳 OPPORTUNITY"), { results: [hans.results[0]], lectures: [{ lecture: id, n: 1 }] });
  /* Found by its English words only: no explanation in the reply. */
  assert.equal((await find("next best")).results[0].zhHans, undefined);

  /* A topic renamed in Traditional, an explanation the student wrote in Simplified, a lecture title in Traditional. */
  await s.call("PATCH", `/lectures/${id}/sections`, { token, json: { section: 0, title: "課程安排" } });
  assert.deepEqual((await find("课程")).results, [{ lecture: id, kind: "topic", text: "課程安排", t: 0, section: 0 }]);
  await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 0, tr: "期中考试在十一月" } });
  assert.deepEqual((await find("期中考試")).results, [
    { lecture: id, kind: "note", text: MIDTERM, t: 18, section: 0, index: 0, id: ids[0][0], zhHans: "期中考试在十一月", zhHant: "期中考試在十一月", off: false, mine: false, star: false }
  ]);
  assert.deepEqual(await find("经济学"), { results: [], lectures: [{ lecture: id, n: 0 }] });

  /* The reply without find=1 is unchanged: the text of the points only. */
  assert.deepEqual((await s.call("GET", "/search?q=" + encodeURIComponent("機會成本"), { token })).body, { results: [] });
});

test("GET /search?find=1&course=: one course; another student's lectures and courses are never found", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), other = await s.signIn("CODE-B"), find = finder(s, token);
  const econ = await newCourse(s, token, "ECON 1001"), law = await newCourse(s, token, "LAWS 1002");
  const inEcon = await readyLecture(s, token, { courseId: econ }), inLaw = await readyLecture(s, token, { courseId: law });
  const theirs = await readyLecture(s, other), theirCourse = s.store.lecture(theirs)!.course_id;

  assert.deepEqual((await find("opportunity cost")).lectures, [{ lecture: inLaw, n: 3 }, { lecture: inEcon, n: 3 }]);
  const econOnly = await find("opportunity cost", econ);
  assert.deepEqual(econOnly.lectures, [{ lecture: inEcon, n: 3 }]);
  assert.ok(econOnly.results.every(h => h.lecture === inEcon));
  assert.deepEqual((await finder(s, other)("opportunity cost")).lectures, [{ lecture: theirs, n: 3 }]);

  /* A course that is someone else's, or not there: 404, with find=1 or without. */
  for (const q of [`find=1&q=cost&course=${theirCourse}`, "find=1&q=cost&course=nope", `q=cost&course=${theirCourse}`]) {
    const r = await s.call("GET", "/search?" + q, { token });
    assert.equal(r.status, 404, q); assert.equal(r.body.message, "This course does not exist.");
  }
  /* The reply of section 4 can be kept to one course too. */
  assert.deepEqual((await s.call("GET", `/search?q=next+best&course=${law}`, { token })).body, { results: [{ lecture: inLaw, text: COST, t: 252 }] });
});

test("GET /search?find=1: at most 6 places a lecture with n counting them all, a lecture found by its title, at most 80 lectures", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), find = finder(s, token);
  const id = await readyLecture(s, token, { title: "Elasticity review" });

  for (let i = 0; i < 10; i++) await s.call("POST", `/lectures/${id}/points`, { token, json: { section: 1, text: `Zebra crossing example ${i}.` } });
  const zebra = await find("zebra");
  assert.deepEqual(zebra.lectures, [{ lecture: id, n: 10 }]);
  assert.deepEqual(zebra.results.map(h => [h.text, h.section, h.index]), [0, 1, 2, 3, 4, 5].map(i => [`Zebra crossing example ${i}.`, 1, i + 1]));
  assert.deepEqual(await find("REVIEW elasticity"), { results: [], lectures: [{ lecture: id, n: 0 }] });

  /* 81 lectures with the same notes, each newer than the one before: the newest 80, and more: true. */
  const copies: string[] = [];
  for (let i = 0; i < 80; i++) {
    const copy = `copy${i}`, at = new Date(Date.now() + (i + 1) * 60_000).toISOString();
    s.store.db.exec("CREATE TEMP TABLE one AS SELECT * FROM lectures WHERE id = '" + id + "'");
    s.store.db.prepare("UPDATE one SET id = ?, created_at = ?").run(copy, at);
    s.store.db.exec("INSERT INTO lectures SELECT * FROM one; DROP TABLE one");
    s.store.db.prepare("INSERT INTO details (lecture_id, detail_json, created_at) SELECT ?, detail_json, created_at FROM details WHERE lecture_id = ?").run(copy, id);
    copies.unshift(copy);
  }
  const many = await find("opportunity cost");
  assert.deepEqual(many.lectures, copies.map(lecture => ({ lecture, n: 3 })));
  assert.equal(many.results.length, 240);
  assert.equal(many.more, true);
  assert.equal((await find("zebra")).more, true);
  assert.equal((await find("zebra", s.store.lecture(id)!.course_id)).results.length, 480);
});

test("GET /search?find=1: what the lecture page shows: no times for topics of a study pack, nothing from notes being written again", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), find = finder(s, token);

  /* A study pack from slides alone (slides-pack.test.ts): topics and points have no time, and there is no transcript. */
  const course = await newCourse(s, token, "ECON 1001");
  const pack = (await s.call("POST", "/lectures", { token, json: { courseId: course, title: "Week 10", language: "en", source: "slides" } })).body.id as string;
  await s.call("POST", `/lectures/${pack}/slides`, { token, body: fileForm("%PDF-1.4 fake", "week10.pdf") });
  await s.call("POST", `/lectures/${pack}/finish`, { token, json: { duration: 0 } });
  await s.pipeline.idle();
  const ids = await pointIds(s, token, pack);
  assert.deepEqual((await find("page")).results, [
    { lecture: pack, kind: "topic", text: "Page 1", t: null, section: 0 },
    { lecture: pack, kind: "topic", text: "Page 2", t: null, section: 1 }
  ]);
  assert.deepEqual((await find("explained opportunity")).results, [
    { lecture: pack, kind: "note", text: "Slide 2 explained: Opportunity cost", t: null, section: 1, index: 0, id: ids[1][0], off: false, mine: false, star: false }
  ]);

  /* A recording added to the pack: while its notes are written again, GET /lectures/:id has none, and neither has search. */
  s.store.db.prepare("UPDATE lectures SET status = 'processing', refile = 0 WHERE id = ?").run(pack);
  assert.deepEqual(await find("page"), { results: [], lectures: [] });
  /* Slides being put under notes that are there: the notes are still shown, and found. */
  s.store.db.prepare("UPDATE lectures SET status = 'processing', refile = 1 WHERE id = ?").run(pack);
  assert.equal((await find("page")).results.length, 2);

  /* A lecture still recording has no notes to find. */
  const live = (await s.call("POST", "/lectures", { token, json: { courseId: course, title: "Page turner", language: "en", source: "record" } })).body.id as string;
  assert.ok(live && !(await find("turner")).lectures.length);
});
