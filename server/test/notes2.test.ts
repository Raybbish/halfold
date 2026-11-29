/* The notes are the student's own: the designer's round of 2026-11-26 (API-CHANGES.md 17). Editing a point in place
   (text, star, explanation) with `expect` and `id`, adding one where it goes, moving it, topic titles, the summary,
   flashcards, notes typed in class, what a shared link shows, and slides added later keeping all of it. The sequences
   follow the designer's stand-in server (halfold-source/tests/edit_server.py). */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Detail, Point } from "../../src/types";
import { ErrorReplySchema, FlashcardSchema, HomeSchema, LectureReplySchema, PointSchema, ReviewReplySchema, SharedReplySchema } from "../src/shapes";
import { CHANGED } from "../src/notes/edits";
import { explainPrompt, readExplanation } from "../src/notes/explain";
import { fileForm, liveLecture, readyLecture, setup } from "./helpers";

type S = ReturnType<typeof setup>;
const isError = (r: { body: unknown }) => ErrorReplySchema.parse(r.body);
const getDetail = async (s: S, token: string, id: string) => LectureReplySchema.parse((await s.call("GET", `/lectures/${id}`, { token })).body).detail!;
const texts = (d: Detail, si: number) => d.sections[si].points.map(p => p.text);
const start = (text: string) => text.slice(0, 60);

/* The designer's test notes: two topics, five points, the first with an explanation; two cards. */
async function lecture(s: S, token: string) {
  const id = await readyLecture(s, token);
  s.store.editDetail(id, d => {
    d.summary = ["Membranes are bilayers.", "Proteins move things across."];
    d.sections = [
      { title: "Membranes", start: 0, end: 300, points: [
        { t: 60, text: "A membrane is a bilayer.", off: false, slide: null, zhHans: "膜是双层结构。", zhHant: "膜是雙層結構。" },
        { t: 120, text: "Proteins sit in the membrane.", off: true, slide: null },
        { t: 200, text: "Cholesterol keeps it fluid.", off: false, slide: null }] },
      { title: "Transport", start: 300, end: 600, points: [
        { t: 350, text: "Diffusion needs no energy.", off: false, slide: null },
        { t: 500, text: "Pumps use ATP.", off: false, slide: null }] }];
    d.flashcards = [{ q: "What is a membrane?", a: "A bilayer." }, { q: "What do pumps use?", a: "ATP." }, { q: "What keeps it fluid?", a: "Cholesterol." }];
  });
  return id;
}

/* ---------- GET /home ---------- */

test("GET /home lists notes2 in features, and nothing else (no usage events)", async t => {
  const s = setup(); t.after(() => s.close());
  const home = HomeSchema.parse((await s.call("GET", "/home", { token: await s.signIn() })).body);
  assert.deepEqual(home.features, ["notes2"]);
});

/* ---------- a point's text ---------- */

test("text: the first change keeps what Halfold wrote (orig, edited); a later one keeps it too; writing it again restores; the reply is the point", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  const first = (await getDetail(s, token, id)).sections[0].points[1];
  assert.ok(first.id, "points come with ids");

  let r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 1, text: "Proteins sit in it.", expect: start(first.text) } });
  assert.equal(r.status, 200);
  assert.deepEqual(PointSchema.parse(r.body), { ...first, text: "Proteins sit in it.", orig: "Proteins sit in the membrane.", edited: true });
  r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 1, text: "Proteins float in it.", expect: "Proteins sit in it.", id: first.id } });
  assert.deepEqual(r.body, { ...first, text: "Proteins float in it.", orig: "Proteins sit in the membrane.", edited: true });
  /* "Restore what Halfold wrote" is a plain change back to orig. */
  r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 1, text: "Proteins sit in the membrane.", expect: "Proteins float in it." } });
  assert.deepEqual(r.body, first);
  assert.deepEqual((await getDetail(s, token, id)).sections[0].points[1], first);
  /* The same text again changes nothing. */
  r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 1, text: "Proteins sit in the membrane." } });
  assert.deepEqual(r.body, first);

  /* The student's own point has no original. */
  const own = (await s.call("POST", `/lectures/${id}/points`, { token, json: { section: 1, text: "Ask about osmosis." } })).body as Point;
  r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 1, index: 2, text: "Ask about osmosis on Friday.", expect: "Ask about osmosis.", id: own.id } });
  assert.deepEqual(r.body, { ...own, text: "Ask about osmosis on Friday." });
  /* No point here had an explanation: none was written. */
  assert.equal(s.explain.calls.length, 0);
});

test("text: a point with a Chinese explanation gets it written again, in both scripts, and the reply carries it; the call is logged", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  const r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 0, text: "A membrane is a lipid bilayer.", expect: "A membrane is a bilayer." } });
  assert.equal(r.status, 200);
  const p = PointSchema.parse(r.body);
  assert.deepEqual([p.text, p.zhHans, p.zhHant, p.edited, p.orig], ["A membrane is a lipid bilayer.", "新解释：A membrane is a lipid bilayer.", "新解釋：A membrane is a lipid bilayer.", true, "A membrane is a bilayer."]);
  assert.deepEqual((await getDetail(s, token, id)).sections[0].points[0], p);
  /* The model got the point before and after, with the lecture. */
  assert.deepEqual(s.explain.calls, [{ courseCode: "ECON 1001", title: "Week 9", text: "A membrane is a lipid bilayer.", before: { text: "A membrane is a bilayer.", zh: "膜是双层结构。" } }]);
  const cost = s.store.costs().filter(c => c.stage === "explain");
  assert.equal(cost.length, 1); assert.equal(cost[0].lecture_id, id); assert.equal(cost[0].model, "stub-flash");
  assert.equal(JSON.parse(cost[0].meta_json!).completed, true); assert.ok(!cost[0].meta_json!.includes("lipid"), "the text is not logged");

  /* The model failing: the text is saved all the same, the explanation stays as it was, and the call is still logged. */
  s.explain.replies.push(new Error("busy"));
  const failed = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 0, text: "A membrane: two layers of lipids.", expect: "A membrane is a lipid bilayer." } });
  assert.equal(failed.status, 200);
  assert.deepEqual([failed.body.text, failed.body.zhHans, failed.body.zhHant], ["A membrane: two layers of lipids.", p.zhHans, p.zhHant]);
  assert.deepEqual(s.store.costs().filter(c => c.stage === "explain").map(c => JSON.parse(c.meta_json!).completed), [true, false]);
});

test("explain: the prompt has both versions of the point; a reply in one script is converted into the other; no explanation is an error", () => {
  const p = explainPrompt({ courseCode: "BIO 101", title: "Cells", text: "A membrane is a lipid bilayer.", before: { text: "A membrane is a bilayer.", zh: "膜是双层结构。" } });
  assert.match(p.user, /The point before: A membrane is a bilayer\.\nIts explanation before: 膜是双层结构。\n\nThe point now: A membrane is a lipid bilayer\.$/);
  assert.match(p.system, /"zhHans"/); assert.match(p.system, /"zhHant"/);
  assert.deepEqual(readExplanation(JSON.stringify({ zhHans: " 膜是脂质双层。 ", zhHant: "膜是脂質雙層。" })), { zhHans: "膜是脂质双层。", zhHant: "膜是脂質雙層。" });
  assert.deepEqual(readExplanation(JSON.stringify({ zhHant: "膜是脂質雙層。" })), { zhHans: "膜是脂质双层。", zhHant: "膜是脂質雙層。" });
  assert.throws(() => readExplanation("{}"), /no explanation/); assert.throws(() => readExplanation("not json"), /not JSON/);
});

/* ---------- star and explanation ---------- */

test("star: true marks a point, false takes the mark away; the text, explanation and place stay", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  const p = (await getDetail(s, token, id)).sections[0].points[0];
  let r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 0, star: true, expect: start(p.text), id: p.id } });
  assert.equal(r.status, 200); assert.deepEqual(r.body, { ...p, star: true });
  assert.equal((await getDetail(s, token, id)).sections[0].points[0].star, true);
  r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 0, star: false, expect: start(p.text) } });
  assert.deepEqual(r.body, p);
  assert.equal("star" in (await getDetail(s, token, id)).sections[0].points[0], false);
  assert.equal(s.explain.calls.length, 0);
});

test("tr: the student's explanation becomes the explanation in both scripts; an empty one removes it", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  let r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 0, tr: " 膜是兩層脂質。 ", expect: "A membrane is a bilayer." } });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.text, r.body.zhHant, r.body.zhHans, r.body.edited], ["A membrane is a bilayer.", "膜是兩層脂質。", "膜是两层脂质。", undefined]);
  /* A point that had none gets one. */
  r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 1, index: 1, tr: "泵要用 ATP。", expect: "Pumps use ATP." } });
  assert.deepEqual([r.body.zhHans, r.body.zhHant], ["泵要用 ATP。", "泵要用 ATP。"]);
  r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 0, tr: "", expect: "A membrane is a bilayer." } });
  assert.deepEqual([r.body.zhHans, r.body.zhHant, r.body.zh], [undefined, undefined, undefined]);
  assert.equal(s.explain.calls.length, 0);
});

test("PATCH /points: one change at a time; bad values are a 400 and change nothing", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token), before = s.store.detail(id)!;
  for (const json of [{ section: 0, index: 0 }, { section: 0, index: 0, text: "x", star: true }, { section: 0, index: 0, star: true, tr: "x" }, { section: 0, index: 0, star: "yes" },
    { section: 0, index: 0, tr: 5 }, { section: 0, index: 0, tr: "x".repeat(2001) }, { section: 0, index: 0, text: "x", expect: 5 }, { section: 0, index: 0, text: "x", id: 7 },
    { section: 0, index: 0, text: "x", id: "" }]) {
    const r = await s.call("PATCH", `/lectures/${id}/points`, { token, json }); assert.equal(r.status, 400, JSON.stringify(json)); isError(r);
  }
  assert.deepEqual(s.store.detail(id), before);
});

/* ---------- expect and id ---------- */

test("expect: a point that does not start as the page believes is a 409 and nothing changes; only the first 60 characters count", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  const long = "Diffusion needs no energy: molecules move from where there are more of them to where there are fewer, down the gradient.";
  await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 1, index: 0, text: long } });
  const before = s.store.detail(id)!;
  for (const [m, path, json] of [
    ["PATCH", "/points", { section: 1, index: 0, text: "x", expect: "Diffusion needs no energy." }],          // changed on another device since
    ["PATCH", "/points", { section: 1, index: 1, star: true, expect: start(long) }],                            // the place moved
    ["PATCH", "/points", { section: 0, index: 0, tr: "x", expect: "A membrane" }],                              // a beginning shorter than 60 is the whole text
    ["DELETE", "/points", { section: 1, index: 1, expect: "Pumps use ATP. Always." }],
    ["POST", "/points/move", { section: 1, index: 1, toSection: 0, toIndex: 0, expect: "Pumps" }]] as const) {
    const r = await s.call(m, `/lectures/${id}${path}`, { token, json });
    assert.equal(r.status, 409, `${m} ${JSON.stringify(json)}`); assert.equal(isError(r).message, CHANGED);
  }
  assert.deepEqual(s.store.detail(id), before);
  /* The first 60 characters, as the front end sends them, match a longer text. */
  const ok = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 1, index: 0, star: true, expect: long.slice(0, 60) } });
  assert.equal(ok.status, 200); assert.equal(ok.body.text, long);
});

test("id: the point is found by its id even when another device moved it; an id that is gone is a 409", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  const pumps = (await getDetail(s, token, id)).sections[1].points[1];
  /* Another device adds a note above it. */
  await s.call("POST", `/lectures/${id}/points`, { token, json: { section: 1, index: 0, text: "Added on my phone." } });
  /* This page still thinks Pumps is at index 1: without the id that would be a 409; with it, the edit lands on Pumps. */
  assert.equal((await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 1, index: 1, text: "Pumps use ATP. Stale.", expect: "Pumps use ATP." } })).status, 409);
  const r = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 1, index: 1, text: "Pumps use ATP, always.", expect: "Pumps use ATP.", id: pumps.id } });
  assert.equal(r.status, 200);
  assert.deepEqual(texts(s.store.detail(id)!, 1), ["Added on my phone.", "Diffusion needs no energy.", "Pumps use ATP, always."]);
  /* Deleted on the other device. */
  await s.call("DELETE", `/lectures/${id}/points`, { token, json: { section: 1, index: 2, id: pumps.id } });
  const gone = await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 1, index: 2, star: true, id: pumps.id } });
  assert.equal(gone.status, 409); assert.equal(isError(gone).message, CHANGED);
});

test("ids: every point of new notes has one, unique in its lecture; notes saved before ids get them at their first edit, and keep them", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await readyLecture(s, token);
  const ids = (await getDetail(s, token, id)).sections.flatMap(x => x.points.map(p => p.id));
  assert.ok(ids.every(x => /^[A-Za-z0-9]{8}$/.test(x!))); assert.equal(new Set(ids).size, ids.length);
  /* Notes as an older server saved them. */
  const old = await readyLecture(s, token);
  const raw = s.store.detail(old)!; raw.sections.forEach(x => x.points.forEach(p => delete p.id));
  (s.store as unknown as { db: { prepare(q: string): { run(...a: unknown[]): void } } }).db.prepare("UPDATE details SET detail_json = ? WHERE lecture_id = ?").run(JSON.stringify(raw), old);
  assert.equal((await getDetail(s, token, old)).sections[0].points[0].id, undefined);
  const r = await s.call("PATCH", `/lectures/${old}/points`, { token, json: { section: 0, index: 0, star: true } });
  assert.ok(r.body.id);
  const after = await getDetail(s, token, old);
  assert.ok(after.sections.every(x => x.points.every(p => p.id)));
  await s.call("PATCH", `/lectures/${old}/points`, { token, json: { section: 1, index: 0, star: true } });
  assert.deepEqual((await getDetail(s, token, old)).sections.map(x => x.points.map(p => p.id)), after.sections.map(x => x.points.map(p => p.id)));
});

/* ---------- adding, deleting, moving ---------- */

test("POST /points: index puts the note where it goes; t and slide are kept; a place past the end is a 409; a slide the lecture lacks is a 400", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  let r = await s.call("POST", `/lectures/${id}/points`, { token, json: { section: 0, text: "My addition", index: 1 } });
  assert.equal(r.status, 200);
  assert.deepEqual(PointSchema.parse(r.body), { t: null, text: "My addition", mine: true, off: false, slide: null, id: r.body.id });
  /* Written while listening: the moment of the recording. Put into the notes from a note typed in class: the same. */
  r = await s.call("POST", `/lectures/${id}/points`, { token, json: { section: 1, text: "ask about osmosis", index: 1, t: 420.04 } });
  assert.deepEqual([r.body.t, r.body.mine], [420, true]);
  r = await s.call("POST", `/lectures/${id}/points`, { token, json: { section: 1, text: "Last.", index: 3 } });
  assert.equal(r.status, 200);
  const d = s.store.detail(id)!;
  assert.deepEqual(texts(d, 0), ["A membrane is a bilayer.", "My addition", "Proteins sit in the membrane.", "Cholesterol keeps it fluid."]);
  assert.deepEqual(texts(d, 1), ["Diffusion needs no energy.", "ask about osmosis", "Pumps use ATP.", "Last."]);
  assert.equal(new Set(d.sections.flatMap(x => x.points.map(p => p.id))).size, 8);

  const past = await s.call("POST", `/lectures/${id}/points`, { token, json: { section: 1, text: "x", index: 5 } });
  assert.equal(past.status, 409); assert.equal(isError(past).message, CHANGED);
  const noSlide = await s.call("POST", `/lectures/${id}/points`, { token, json: { section: 1, text: "x", slide: 3 } });
  assert.equal(noSlide.status, 400); assert.equal(isError(noSlide).message, "That slide is not in this lecture.");
  for (const json of [{ section: 0, text: "x", index: -1 }, { section: 0, text: "x", t: -5 }, { section: 0, text: "x", t: "60" }, { section: 0, text: "x", slide: 1.5 }]) {
    const bad = await s.call("POST", `/lectures/${id}/points`, { token, json }); assert.equal(bad.status, 400, JSON.stringify(json)); isError(bad);
  }
  assert.deepEqual(s.store.detail(id), d);

  /* A slide the lecture has. */
  const withSlides = await readyLecture(s, token, { slides: true });
  r = await s.call("POST", `/lectures/${withSlides}/points`, { token, json: { section: 1, text: "On page 2.", index: 1, slide: 2 } });
  assert.deepEqual([r.status, r.body.slide], [200, 2]);
});

test("move: toIndex is the place once the point is taken out; across topics; a place past the end is a 409 and nothing moves", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  const move = (json: object) => s.call("POST", `/lectures/${id}/points/move`, { token, json });
  /* One down in its own topic: taken out of 0, put at 1. */
  assert.equal((await move({ section: 0, index: 0, toSection: 0, toIndex: 1, expect: "A membrane is a bilayer." })).status, 204);
  assert.deepEqual(texts(s.store.detail(id)!, 0), ["Proteins sit in the membrane.", "A membrane is a bilayer.", "Cholesterol keeps it fluid."]);
  /* Down past the last of its topic: first of the next one. */
  await move({ section: 0, index: 2, toSection: 1, toIndex: 0, expect: "Cholesterol keeps it fluid." });
  /* Up past the first of its topic: last of the one before. */
  await move({ section: 1, index: 1, toSection: 0, toIndex: 2, expect: "Diffusion needs no energy." });
  /* To the end of its own topic: taken out, the topic has one fewer. */
  const pumps = s.store.detail(id)!.sections[1].points[1];
  await move({ section: 1, index: 0, toSection: 1, toIndex: 1, expect: "Cholesterol keeps it fluid." });
  let d = s.store.detail(id)!;
  assert.deepEqual(texts(d, 0), ["Proteins sit in the membrane.", "A membrane is a bilayer.", "Diffusion needs no energy."]);
  assert.deepEqual(texts(d, 1), ["Pumps use ATP.", "Cholesterol keeps it fluid."]);
  /* A point keeps everything as it moves. */
  assert.deepEqual(d.sections[1].points[0], pumps);
  assert.deepEqual(d.sections[0].points[1].zhHans, "膜是双层结构。");

  for (const json of [{ section: 1, index: 0, toSection: 1, toIndex: 2 }, { section: 1, index: 0, toSection: 2, toIndex: 0 }, { section: 1, index: 5, toSection: 0, toIndex: 0 }]) {
    const r = await move(json); assert.ok(r.status === 409 || r.status === 404, JSON.stringify(json)); isError(r);
  }
  for (const json of [{ section: 1, index: 0, toSection: 0 }, { section: 1, index: 0, toSection: "0", toIndex: 0 }, { section: 1, index: 0, toSection: 0, toIndex: -1 }]) {
    const r = await move(json); assert.equal(r.status, 400, JSON.stringify(json)); isError(r);
  }
  assert.deepEqual(s.store.detail(id), d);
  d = await getDetail(s, token, id);   // still notes that pass the contract
  assert.equal(d.sections.length, 2);
});

/* The changes the designer's page sends while a student edits, one after another, each with the place the page works out
   (55-edit.js sIdx): notes not sent yet and deletes held back for "Undo" are not counted. */
test("queued changes in the order the page sends them: edit, Enter for a new note, delete then undo, delete then edit, star, move; the server ends where the page is", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  const send = async (m: string, path: string, json: object, status = path === "/points" && m !== "DELETE" ? 200 : 204) => {
    const r = await s.call(m, `/lectures/${id}${path}`, { token, json }); assert.equal(r.status, status, `${m} ${path} ${JSON.stringify(json)}: ${r.text}`); return r.body;
  };
  /* The page's own copy of section 0, changed as the student goes. */
  const page = ["A membrane is a bilayer.", "Proteins sit in the membrane.", "Cholesterol keeps it fluid."];
  await send("PATCH", "/points", { section: 0, index: 0, text: "A membrane is a bilayer. Two layers.", expect: "A membrane is a bilayer." });
  page[0] = "A membrane is a bilayer. Two layers.";
  /* Enter at the end of it: a new note right below. */
  await send("POST", "/points", { section: 0, text: "My addition", index: 1 }); page.splice(1, 0, "My addition");
  assert.deepEqual(texts(s.store.detail(id)!, 0), page);
  /* Delete "Proteins..." (index 2) and Undo within 7 seconds: nothing is sent, so the next change counts it. */
  await send("PATCH", "/points", { section: 0, index: 2, text: "Proteins sit in the membrane. Yes.", expect: "Proteins sit in the membrane." });
  page[2] = "Proteins sit in the membrane. Yes.";
  /* Delete "My addition", then edit "Cholesterol..." straight away: the delete goes first, the edit counts without it. */
  await send("DELETE", "/points", { section: 0, index: 1, expect: "My addition" }); page.splice(1, 1);
  await send("PATCH", "/points", { section: 0, index: 2, text: "Cholesterol keeps it fluid. Yes.", expect: "Cholesterol keeps it fluid." });
  page[2] = "Cholesterol keeps it fluid. Yes.";
  assert.deepEqual(texts(s.store.detail(id)!, 0), page);
  /* A star, then the starred note one down, then Alt+Down twice more into the next topic. */
  await send("PATCH", "/points", { section: 0, index: 0, star: true, expect: start(page[0]) });
  await send("POST", "/points/move", { section: 0, index: 0, toSection: 0, toIndex: 1, expect: start(page[0]) }); page.splice(1, 0, page.shift()!);
  await send("POST", "/points/move", { section: 0, index: 1, toSection: 0, toIndex: 2, expect: start(page[1]) }); page.push(page.splice(1, 1)[0]);
  await send("POST", "/points/move", { section: 0, index: 2, toSection: 1, toIndex: 0, expect: start(page[2]) });
  const moved = page.pop()!;
  const d = s.store.detail(id)!;
  assert.deepEqual(texts(d, 0), page);
  assert.deepEqual(texts(d, 1), [moved, "Diffusion needs no energy.", "Pumps use ATP."]);
  assert.deepEqual([d.sections[1].points[0].star, d.sections[1].points[0].orig], [true, "A membrane is a bilayer."]);
  /* Topic title, summary and an explanation line. */
  await send("PATCH", "/sections", { section: 1, title: "Getting across" });
  await send("PATCH", "", { summary: ["Membranes are bilayers.", "Proteins move things across. Some need ATP."] });
  await send("PATCH", "/points", { section: 1, index: 1, tr: "擴散不需要能量。我补一句", expect: "Diffusion needs no energy." });
  const end = await getDetail(s, token, id);
  assert.equal(end.sections[1].title, "Getting across");
  assert.deepEqual(end.summary, ["Membranes are bilayers.", "Proteins move things across. Some need ATP."]);
  /* Kept as the student wrote it, in the script they mostly wrote; the other one converted. */
  assert.deepEqual([end.sections[1].points[1].zhHant, end.sections[1].points[1].zhHans], ["擴散不需要能量。我补一句", "扩散不需要能量。我补一句"]);
  /* Another device adds a note at the top of Transport; a change from this page that still counts the old places is refused, and the phone's note stays. */
  await send("POST", "/points", { section: 1, text: "Added on my phone.", index: 0 });
  await send("PATCH", "/points", { section: 1, index: 1, text: "Diffusion needs no energy. Stale.", expect: "Diffusion needs no energy." }, 409);
  assert.deepEqual(texts(s.store.detail(id)!, 1), ["Added on my phone.", moved, "Diffusion needs no energy.", "Pumps use ATP."]);
});

test("DELETE /points with expect and id: the right note goes; a stale one is a 409; an old client without them still works", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  const chol = s.store.detail(id)!.sections[0].points[2];
  assert.equal((await s.call("DELETE", `/lectures/${id}/points`, { token, json: { section: 0, index: 1, expect: "Cholesterol" } })).status, 409);
  assert.equal((await s.call("DELETE", `/lectures/${id}/points`, { token, json: { section: 0, index: 1, id: chol.id, expect: start(chol.text) } })).status, 204);
  assert.deepEqual(texts(s.store.detail(id)!, 0), ["A membrane is a bilayer.", "Proteins sit in the membrane."]);
  assert.equal((await s.call("DELETE", `/lectures/${id}/points`, { token, json: { section: 0, index: 0 } })).status, 204);
  assert.deepEqual(texts(s.store.detail(id)!, 0), ["Proteins sit in the membrane."]);
});

/* ---------- topics and the summary ---------- */

test("PATCH /sections changes a topic's title; empty or too long is a 400; a topic that is not there a 404", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  assert.equal((await s.call("PATCH", `/lectures/${id}/sections`, { token, json: { section: 1, title: "  Getting \n across " } })).status, 204);
  const d = s.store.detail(id)!;
  assert.deepEqual(d.sections.map(x => x.title), ["Membranes", "Getting across"]);
  for (const json of [{ section: 1, title: " " }, { section: 1, title: "x".repeat(161) }, { section: -1, title: "x" }, { title: "x" }]) {
    const r = await s.call("PATCH", `/lectures/${id}/sections`, { token, json }); assert.equal(r.status, 400, JSON.stringify(json)); isError(r);
  }
  const r = await s.call("PATCH", `/lectures/${id}/sections`, { token, json: { section: 2, title: "x" } });
  assert.equal(r.status, 404); isError(r);
  assert.deepEqual(s.store.detail(id), d);
});

test("PATCH /lectures/:id {summary}: the lines as written, blank ones left out; none removes it; limits; only once there are notes", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  const set = (json: object) => s.call("PATCH", `/lectures/${id}`, { token, json });
  assert.equal((await set({ summary: [" Membranes are  bilayers. ", " ", "", "Pumps use ATP."] })).status, 204);
  assert.deepEqual((await getDetail(s, token, id)).summary, ["Membranes are bilayers.", "Pumps use ATP."]);
  /* Up to 10 lines (the model writes 5 at most); the title can change in the same request. */
  const ten = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}.`);
  assert.equal((await set({ summary: ten, title: "Cells" })).status, 204);
  assert.deepEqual((await getDetail(s, token, id)).summary, ten); assert.equal(s.store.lecture(id)!.title, "Cells");
  for (const json of [{ summary: [...ten, "Eleven."] }, { summary: "One line." }, { summary: ["ok", 5] }, { summary: ["x".repeat(601)] }]) {
    const r = await set(json); assert.equal(r.status, 400, JSON.stringify(json)); isError(r);
  }
  assert.equal((await set({ summary: [] })).status, 204);
  assert.equal((await getDetail(s, token, id)).summary, undefined);
  /* Before the notes are written there is no summary to change (the title still can be). */
  const live = await liveLecture(s, token);
  const early = await s.call("PATCH", `/lectures/${live}`, { token, json: { summary: ["x"] } });
  assert.equal(early.status, 409); assert.equal(isError(early).message, "This lecture has no notes yet.");
});

/* ---------- flashcards ---------- */

test("cards: add with a time, edit in place, delete; the known cards keep meaning the same cards, in the lecture and in GET /review", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token);
  let r = await s.call("POST", `/lectures/${id}/cards`, { token, json: { q: " Does diffusion need energy? ", a: "No.", t: 350 } });
  assert.equal(r.status, 200); assert.deepEqual(FlashcardSchema.parse(r.body), { q: "Does diffusion need energy?", a: "No.", t: 350 });
  r = await s.call("POST", `/lectures/${id}/cards`, { token, json: { q: "Q without a time", a: "A" } });
  assert.deepEqual(r.body, { q: "Q without a time", a: "A" });
  /* Edited in place: same place, same time. */
  r = await s.call("PATCH", `/lectures/${id}/cards`, { token, json: { index: 3, q: "Does diffusion use ATP?", a: "No, it needs no energy." } });
  assert.equal(r.status, 200); assert.deepEqual(r.body, { q: "Does diffusion use ATP?", a: "No, it needs no energy.", t: 350 });
  assert.deepEqual((await getDetail(s, token, id)).flashcards.map(c => c.q), ["What is a membrane?", "What do pumps use?", "What keeps it fluid?", "Does diffusion use ATP?", "Q without a time"]);

  /* Cards 0, 2 and 3 known; delete card 1: the known ones are now 0, 1 and 2. */
  await s.call("PUT", `/lectures/${id}/progress`, { token, json: { known: [0, 2, 3], quizScore: 70 } });
  assert.equal((await s.call("DELETE", `/lectures/${id}/cards`, { token, json: { index: 1 } })).status, 204);
  let d = await getDetail(s, token, id);
  assert.deepEqual(d.flashcards.map(c => c.q), ["What is a membrane?", "What keeps it fluid?", "Does diffusion use ATP?", "Q without a time"]);
  assert.deepEqual(d.progress, { known: [0, 1, 2] }); assert.equal(s.store.progress(id)!.quizScore, 70);
  let review = ReviewReplySchema.parse((await s.call("GET", "/review", { token })).body);
  assert.deepEqual(review.cards.map(c => [c.index, c.q]), [[3, "Q without a time"]]);
  /* Deleting a known card: it goes from the known ones. */
  await s.call("DELETE", `/lectures/${id}/cards`, { token, json: { index: 0 } });
  d = await getDetail(s, token, id);
  assert.deepEqual(d.progress, { known: [0, 1] });
  review = ReviewReplySchema.parse((await s.call("GET", "/review", { token })).body);
  assert.deepEqual(review.cards.map(c => [c.index, c.q]), [[2, "Q without a time"]]);
  assert.equal(HomeSchema.parse((await s.call("GET", "/home", { token })).body).reviewCount, 1);

  /* A lecture with no progress saved: deleting a card saves none. */
  const other = await lecture(s, token);
  await s.call("DELETE", `/lectures/${other}/cards`, { token, json: { index: 0 } });
  assert.equal(s.store.progress(other), null);
});

test("cards: bad input is a 400, a card that is not there a 404, someone else's lecture a 404, no notes yet a 409", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await lecture(s, token), before = s.store.detail(id)!;
  for (const [m, json] of [["POST", { q: "", a: "a" }], ["POST", { q: "q", a: " " }], ["POST", { q: "q", a: "a", t: -1 }], ["POST", { q: "x".repeat(2001), a: "a" }],
    ["PATCH", { index: 0, q: "q" }], ["PATCH", { index: "0", q: "q", a: "a" }], ["DELETE", {}], ["DELETE", { index: 0.5 }]] as const) {
    const r = await s.call(m, `/lectures/${id}/cards`, { token, json }); assert.equal(r.status, 400, `${m} ${JSON.stringify(json)}`); isError(r);
  }
  for (const [m, json] of [["PATCH", { index: 3, q: "q", a: "a" }], ["DELETE", { index: 3 }]] as const) {
    const r = await s.call(m, `/lectures/${id}/cards`, { token, json }); assert.equal(r.status, 404, m);
    assert.equal(isError(r).message, "This flashcard is no longer there. Open the lecture again to see its cards.");
  }
  assert.deepEqual(s.store.detail(id), before);
  assert.equal((await s.call("POST", `/lectures/${id}/cards`, { token: await s.signIn("CODE-B"), json: { q: "q", a: "a" } })).status, 404);
  const live = await liveLecture(s, token);
  assert.equal((await s.call("POST", `/lectures/${live}/cards`, { token, json: { q: "q", a: "a" } })).status, 409);
});

/* ---------- notes typed in class ---------- */

test("notes typed in class: {t, kind: note, text} comes back in detail.marks by time with the other marks; the same note twice is kept once", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await liveLecture(s, token);
  for (const json of [{ t: 1200, kind: "note", text: " ask about osmosis " }, { t: 408, kind: "important" }, { t: 1200, kind: "note", text: "ask about osmosis" },
    { t: 1200, kind: "note", text: "and about pumps" }, { t: 30.04, kind: "note", text: "Room changed to LT2", extra: 1 }])
    assert.equal((await s.call("POST", `/lectures/${id}/marks`, { token, json })).status, 204, JSON.stringify(json));
  assert.deepEqual(s.store.marks(id), [{ t: 30, kind: "note", text: "Room changed to LT2" }, { t: 408, kind: "important" },
    { t: 1200, kind: "note", text: "ask about osmosis" }, { t: 1200, kind: "note", text: "and about pumps" }]);
  for (const json of [{ t: 5, kind: "note" }, { t: 5, kind: "note", text: "  " }, { t: 5, kind: "note", text: "x".repeat(2001) }, { t: 5, kind: "note", text: 7 }]) {
    const r = await s.call("POST", `/lectures/${id}/marks`, { token, json }); assert.equal(r.status, 400, JSON.stringify(json)); isError(r);
  }
  /* They count towards the 500 marks of a lecture. */
  for (let i = 0; i < 496; i++) s.store.addMark(id, 2000 + i, "lost");
  const full = await s.call("POST", `/lectures/${id}/marks`, { token, json: { t: 9, kind: "note", text: "one more" } });
  assert.equal(full.status, 409); isError(full);

  /* Once there are notes they come with them; they are not put in the notes by themselves. */
  const ready = await readyLecture(s, token);
  await s.call("POST", `/lectures/${ready}/marks`, { token, json: { t: 300, kind: "note", text: "ask about osmosis" } });
  const d = await getDetail(s, token, ready);
  assert.deepEqual(d.marks, [{ t: 300, kind: "note", text: "ask about osmosis" }]);
  assert.ok(!d.sections.some(x => x.points.some(p => p.text === "ask about osmosis")));
  /* Deleted with the lecture. */
  await s.call("DELETE", `/lectures/${ready}`, { token });
  assert.deepEqual(s.store.marks(ready), []);
});

/* ---------- what a shared link shows ---------- */

test("the shared page and a saved copy: no stars, no notes typed in class or other marks, no edits' originals; the owner's own points stay", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn("CODE-A", "Ann"), reader = await s.signIn("CODE-B"), id = await lecture(s, token);
  await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 0, star: true } });
  await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 1, text: "Proteins sit in it." } });
  await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 1, star: true } });
  await s.call("POST", `/lectures/${id}/points`, { token, json: { section: 1, text: "My own words.", index: 0, t: 320 } });
  await s.call("POST", `/lectures/${id}/marks`, { token, json: { t: 60, kind: "note", text: "Private: ask for an extension" } });
  await s.call("POST", `/lectures/${id}/marks`, { token, json: { t: 61, kind: "lost" } });
  await s.call("PUT", `/lectures/${id}/progress`, { token, json: { known: [0], quizScore: 1 } });
  const owner = await getDetail(s, token, id);
  assert.equal(owner.marks!.length, 2); assert.equal(owner.sections[0].points[1].edited, true);

  const url = (await s.call("POST", `/lectures/${id}/share`, { token })).body.url as string, shareId = url.split("#/s/")[1];
  const shared = await s.call("GET", `/shared/${shareId}`);
  const sd = SharedReplySchema.parse(shared.body).detail;
  assert.ok(!shared.text.includes('"star"') && !shared.text.includes('"orig"') && !shared.text.includes('"edited"') && !shared.text.includes("extension"), shared.text);
  assert.deepEqual([sd.marks, sd.progress, sd.audio], [undefined, undefined, undefined]);
  /* The notes otherwise as the owner has them: the edited text, their own point with its time, the ids. */
  const plain = (p: Point) => { const { star: _s, orig: _o, edited: _e, ...rest } = p; return rest; };
  assert.deepEqual(sd.sections, owner.sections.map(x => ({ ...x, points: x.points.map(plain) })));
  assert.equal(sd.sections[1].points[0].mine, true);

  const copy = (await s.call("POST", `/shared/${shareId}/save`, { token: reader })).body.id as string;
  const cd = await getDetail(s, reader, copy);
  assert.deepEqual(cd.sections, owner.sections.map(x => ({ ...x, points: x.points.map(p => { const { mine: _m, ...rest } = plain(p); return rest; }) })));
  assert.deepEqual([cd.marks, cd.progress], [undefined, undefined]);
  /* The owner still has all of it. */
  assert.deepEqual(await getDetail(s, token, id), owner);
});

/* ---------- slides added later ---------- */

test("slides added later keep the student's work: own points (with or without a time), edited text and its original, stars, ids", async t => {
  const s = setup(); t.after(() => s.close());
  const token = await s.signIn(), id = await readyLecture(s, token);
  await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 1, index: 0, text: "Edited: the next best alternative." } });
  await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 1, index: 0, star: true } });
  await s.call("PATCH", `/lectures/${id}/points`, { token, json: { section: 0, index: 0, star: true } });
  await s.call("POST", `/lectures/${id}/points`, { token, json: { section: 0, text: "Written while listening.", index: 1, t: 30 } });
  await s.call("POST", `/lectures/${id}/points`, { token, json: { section: 1, text: "My own note.", index: 0 } });
  await s.call("PATCH", `/lectures/${id}/sections`, { token, json: { section: 1, title: "What you give up" } });
  await s.call("PATCH", `/lectures/${id}`, { token, json: { summary: ["My own summary."] } });
  const before = s.store.detail(id)!;

  assert.equal((await s.call("POST", `/lectures/${id}/slides`, { token, body: fileForm("%PDF-1.4 fake", "slides.pdf") })).status, 204);
  await s.pipeline.idle();
  const after = await getDetail(s, token, id);
  assert.equal(s.store.lecture(id)!.status, "ready");
  /* Only the lecturer's points went to the model, with the student's edit; the student's own were left out. */
  assert.deepEqual(s.notes.slideCalls[0].input.sections.map(x => x.points.map(p => p.text)), [["The midterm is on 26 November."], ["Edited: the next best alternative."]]);
  /* Every point as it was, the lecturer's now under a slide. */
  assert.deepEqual(after.sections.map(x => x.points.map(p => [p.text, p.slide])), [
    [["The midterm is on 26 November.", 1], ["Written while listening.", null]],
    [["My own note.", null], ["Edited: the next best alternative.", 2]]]);
  after.sections.forEach((x, si) => x.points.forEach((p, pi) => {
    const { slide: _a, off: _b, ...was } = before.sections[si].points[pi], { slide: _c, off: _d, ...now } = p;
    assert.deepEqual(now, was, `point ${si}.${pi}`);
  }));
  assert.deepEqual(after.sections[1].points[1].orig, "Opportunity cost is the next best thing you give up.");
  assert.deepEqual([after.sections[0].points[0].star, after.sections[1].points[1].star, after.sections[0].points[1].t], [true, true, 30]);
  assert.equal(after.sections[1].title, "What you give up"); assert.deepEqual(after.summary, ["My own summary."]);
});
