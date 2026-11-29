/* Editing a lecture's notes and flashcards (INTEGRATION.md section 2; the designer's round of 2026-11-26, "the notes are
   the student's own", API-CHANGES.md 17). Paths are under /api; every one needs a token.

   A point is found by its section and its place in that section; with notes2 the front end also sends `expect` (the
   start of the text it believes is there) and the point's `id`, so a change made on another device is refused (409)
   instead of landing on the wrong point (notes/edits.ts findPoint). The front end sends one change at a time, in the
   order they were made. Sections are never added or removed by an edit, so the places of the others do not move. */
import { Hono, type Context } from "hono";
import type { Flashcard, Point } from "../../src/types";
import type { LectureRow, Store } from "./db";
import { fail, jsonBody } from "./http/errors";
import { str, type AppEnv, type Deps } from "./routes";
import { CHANGED, NO_NOTE, findPoint, knownAfterDelete, newPointId, setText } from "./notes/edits";
import { zhForms } from "./notes/zh";

export const MAX_NOTE = 2000;
const MAX_POINTS = 3000, MAX_TOPIC = 160, MAX_CARD = 2000, MAX_CARDS = 500, MAX_SECONDS = 12 * 3600, MAX_ID = 64;
/* A point's explanation is written again while the request waits, for at most this long (notes/explain.ts). */
const EXPLAIN_MS = 8000;
const NO_TOPIC = "This topic is no longer there. Open the lecture again to see the latest notes.";
const NO_CARD = "This flashcard is no longer there. Open the lecture again to see its cards.";

/* The notes can be changed once they are written, and not while slides sent later are being matched to them (the
   pipeline saves the notes it read before; notes/slides.ts). */
export function editable(store: Store, l: LectureRow) {
  if (l.status === "processing" && l.refile) fail(409, "Halfold is putting the notes under the slides. Try again in a minute.");
  if (l.status !== "ready" || !store.detail(l.id)) fail(409, "This lecture has no notes yet.");
}

const place = (v: unknown, what = "The note to change was not given.") => typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : fail(400, what);
export const noteText = (v: unknown) => {
  const text = str(v);
  if (!text) fail(400, "Write the note first.");
  if (text.length > MAX_NOTE) fail(400, `A note can be at most ${MAX_NOTE} characters.`);
  return text;
};
/* A moment of the lecture, in seconds, to 0.1 s; null and missing are none. */
const moment = (v: unknown, what: string) => {
  if (v === undefined || v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > MAX_SECONDS) fail(400, what);
  return Math.round((v as number) * 10) / 10;
};
/* notes2: which point the front end means, besides its place. */
const sure = (b: Record<string, unknown>) => {
  const out: { id?: string; expect?: string } = {};
  if (b.id !== undefined && b.id !== null) out.id = typeof b.id === "string" && b.id && b.id.length <= MAX_ID ? b.id : fail(400, "The note to change was not given.");
  if (b.expect !== undefined && b.expect !== null) out.expect = typeof b.expect === "string" ? b.expect : fail(400, "The note to change was not given.");
  return out;
};
const pointById = (store: Store, lectureId: string, id: string) => {
  for (const s of store.detail(lectureId)?.sections ?? []) for (const p of s.points) if (p.id === id) return p;
  return null;
};

export function editingRoutes(deps: Deps) {
  const { store, explain } = deps;
  const r = new Hono<AppEnv>();
  const mine = (c: Context<AppEnv>) => store.userLecture(c.get("user").id, c.req.param("id")!) ?? fail(404, "This lecture does not exist.");

  /* ---------- a point ---------- */
  /* {section, index, text} as before; with notes2 exactly one of text, star (true or false) and tr (the explanation as
     the student wrote it), and expect and id. -> the point as it now is.
     - text: the first change of a point Halfold wrote keeps what it wrote (orig, edited); writing that text again clears
       both (notes/edits.ts setText). The time, slide, "off" and star stay. A point with a Chinese explanation gets it
       written again for the new text, in both scripts, before the reply (explainAgain); if that fails or takes too long,
       the explanation stays as it was and the text is saved all the same.
     - star: true marks it, false takes the mark away (the point then has no star field).
     - tr: becomes the explanation in both scripts (zh.ts: the other script is converted); "" removes it. */
  r.patch("/lectures/:id/points", async c => {
    const l = mine(c), b = await jsonBody(c), si = place(b.section), pi = place(b.index), who = sure(b);
    const given = ["text", "star", "tr"].filter(k => b[k] !== undefined);
    if (given.length !== 1) fail(400, given.length ? "Change one thing at a time: the text, the star or the explanation." : "Write the note first.");
    const text = given[0] === "text" ? noteText(b.text) : null;
    if (given[0] === "star" && typeof b.star !== "boolean") fail(400, "Say whether the note has a star.");
    if (given[0] === "tr" && typeof b.tr !== "string") fail(400, "Write the explanation first.");
    const tr = given[0] === "tr" ? str(b.tr) : null;
    if (tr && tr.length > MAX_NOTE) fail(400, `An explanation can be at most ${MAX_NOTE} characters.`);
    editable(store, l);
    const done = store.editDetail(l.id, d => {
      const { p } = findPoint(d, { section: si, index: pi, ...who });
      const before = { text: p.text, zh: p.zhHans || p.zhHant || p.zh || "" };
      let retell = false;
      if (text !== null) retell = setText(p, text) && !!before.zh;
      else if (tr !== null) {
        delete p.zh; delete p.zhHans; delete p.zhHant;
        if (tr) Object.assign(p, zhForms({ zh: tr }));
      } else if (b.star) p.star = true;
      else delete p.star;
      return { id: p.id!, point: structuredClone(p), before, retell };
    });
    if (done.retell) await explainAgain(c, l, done.id, done.point.text, done.before);
    return c.json<Point>(pointById(store, l.id, done.id) ?? done.point);
  });

  /* The explanation of a point whose text changed, written again (notes/explain.ts) and saved if the point still has
     that text. Every call is logged in costs (stage "explain"), also one whose reply could not be used; not the text. */
  const explainAgain = async (c: Context<AppEnv>, l: LectureRow, id: string, text: string, before: { text: string; zh: string }) => {
    const user = c.get("user"), course = store.course(user.id, l.course_id);
    const log = (u: { inputTokens: number; cachedInputTokens: number; outputTokens: number; reasoningTokens: number }, at: Date, ok: boolean) => {
      const price = explain.usd(u, at);
      store.logCost({ lectureId: l.id, userId: user.id, stage: "explain", provider: explain.provider, model: explain.model, inputTokens: u.inputTokens,
        cachedInputTokens: u.cachedInputTokens, outputTokens: u.outputTokens, reasoningTokens: u.reasoningTokens, usd: price.usd,
        meta: { ...price.meta, completed: ok, chars: text.length } });
    };
    try {
      const call = await explain.explain({ courseCode: course?.code || "", title: l.title, text, before }, AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(EXPLAIN_MS)]));
      log(call.usage, call.startedAt, true);
      /* Not while slides sent meanwhile are being matched: that saves the notes it read before. */
      if (store.lecture(l.id)?.status !== "ready") return;
      store.editDetail(l.id, d => {
        for (const s of d.sections) for (const p of s.points) if (p.id === id && p.text === text) { delete p.zh; p.zhHans = call.zhHans; p.zhHant = call.zhHant; }
      });
    } catch (e) {
      const u = (e as { usage?: Parameters<typeof log>[0] }).usage;
      if (u) log(u, (e as { startedAt?: Date }).startedAt || new Date(), false);
      console.warn(`[explain] ${l.id}: ${(e as Error).message}`);
    }
  };

  /* {section, text} -> the new point, the student's own, last in its section. With notes2 also index (its place in
     the section), t (the moment of the recording it was written at) and slide (one of the lecture's slides). */
  r.post("/lectures/:id/points", async c => {
    const l = mine(c), b = await jsonBody(c), si = place(b.section), text = noteText(b.text);
    const index = b.index === undefined || b.index === null ? null : place(b.index, "The place of the new note could not be read.");
    const t = moment(b.t, "The time of the note could not be read.");
    const slide = b.slide === undefined || b.slide === null ? null : place(b.slide, "The slide of the note could not be read.");
    editable(store, l);
    const point = store.editDetail(l.id, d => {
      const s = d.sections[si] ?? fail(404, NO_NOTE);
      if (slide !== null && !d.slides.some(x => x.n === slide)) fail(400, "That slide is not in this lecture.");
      if (index !== null && index > s.points.length) fail(409, CHANGED);
      if (d.sections.reduce((n, x) => n + x.points.length, 0) >= MAX_POINTS) fail(409, `A lecture can have at most ${MAX_POINTS} notes.`);
      const p: Point = { t, text, mine: true, off: false, slide, id: newPointId(d) };
      s.points.splice(index ?? s.points.length, 0, p);
      return p;
    });
    return c.json<Point>(point);
  });

  /* {section, index}, with notes2 also expect and id. */
  r.delete("/lectures/:id/points", async c => {
    const l = mine(c), b = await jsonBody(c), si = place(b.section), pi = place(b.index), who = sure(b);
    editable(store, l);
    store.editDetail(l.id, d => { const at = findPoint(d, { section: si, index: pi, ...who }); d.sections[at.si].points.splice(at.pi, 1); });
    return c.body(null, 204);
  });

  /* notes2: {section, index, toSection, toIndex, expect, id?}. toIndex is the place in the target section once the point
     has been taken out (so moving a point one down in its own section is toIndex = index + 1). */
  r.post("/lectures/:id/points/move", async c => {
    const l = mine(c), b = await jsonBody(c), si = place(b.section), pi = place(b.index), who = sure(b);
    const ts = place(b.toSection, "Where the note goes was not given."), ti = place(b.toIndex, "Where the note goes was not given.");
    editable(store, l);
    store.editDetail(l.id, d => {
      const at = findPoint(d, { section: si, index: pi, ...who }), to = d.sections[ts] ?? fail(409, CHANGED);
      d.sections[at.si].points.splice(at.pi, 1);
      if (ti > to.points.length) fail(409, CHANGED);
      to.points.splice(ti, 0, at.p);
    });
    return c.body(null, 204);
  });

  /* ---------- a topic's title: {section, title} (notes2) ---------- */
  r.patch("/lectures/:id/sections", async c => {
    const l = mine(c), b = await jsonBody(c), si = place(b.section, "The topic to change was not given."), title = str(b.title).replace(/\s+/g, " ");
    if (!title) fail(400, "Write the title first.");
    if (title.length > MAX_TOPIC) fail(400, `A topic title can be at most ${MAX_TOPIC} characters.`);
    editable(store, l);
    store.editDetail(l.id, d => { (d.sections[si] ?? fail(404, NO_TOPIC)).title = title; });
    return c.body(null, 204);
  });

  /* ---------- flashcards, by their place in detail.flashcards ---------- */
  const side = (v: unknown, empty: string) => {
    const s = str(v);
    if (!s) fail(400, empty);
    if (s.length > MAX_CARD) fail(400, `A side of a flashcard can be at most ${MAX_CARD} characters.`);
    return s;
  };
  const card = (b: Record<string, unknown>) => ({ q: side(b.q, "Write the question first."), a: side(b.a, "Write the answer first.") });
  /* {q, a}, with notes2 maybe t (the moment of the lecture it is about) -> the card, last. */
  r.post("/lectures/:id/cards", async c => {
    const l = mine(c), b = await jsonBody(c), { q, a } = card(b), t = moment(b.t, "The time of the flashcard could not be read.");
    editable(store, l);
    const made = store.editDetail(l.id, d => {
      if (d.flashcards.length >= MAX_CARDS) fail(409, `A lecture can have at most ${MAX_CARDS} flashcards.`);
      const f: Flashcard = { q, a, ...(t !== null ? { t } : {}) };
      d.flashcards.push(f);
      return f;
    });
    return c.json<Flashcard>(made);
  });
  /* notes2: {index, q, a} -> the card, in its place; its time and whether it is known stay. */
  r.patch("/lectures/:id/cards", async c => {
    const l = mine(c), b = await jsonBody(c), i = place(b.index, "The flashcard was not given."), { q, a } = card(b);
    editable(store, l);
    return c.json<Flashcard>(store.editDetail(l.id, d => Object.assign(d.flashcards[i] ?? fail(404, NO_CARD), { q, a })));
  });
  /* {index}. The cards after it move up one place, and so do the ones marked as known (progress.known), so GET /review
     and the lecture's progress still mean the same cards. */
  r.delete("/lectures/:id/cards", async c => {
    const l = mine(c), i = place((await jsonBody(c)).index, "The flashcard was not given.");
    editable(store, l);
    store.editDetail(l.id, d => {
      if (!d.flashcards[i]) fail(404, NO_CARD);
      d.flashcards.splice(i, 1);
      const p = store.progress(l.id);
      if (p) store.saveProgress(l.id, knownAfterDelete(p.known, i), null);
    });
    return c.body(null, 204);
  });

  return r;
}
