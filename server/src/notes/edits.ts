/* The notes are the student's own (the designer's round of 2026-11-26, API-CHANGES.md 17): the pieces of editing that
   do not need a request. Finding the point an edit means, giving points ids, and what of a point is private. */
import { randomBytes } from "node:crypto";
import type { Detail, Point } from "../../../src/types";
import { fail } from "../http/errors";

/* How much of a point's text the front end sends as `expect`: what it believes the point starts with. */
export const EXPECT_CHARS = 60;
export const CHANGED = "These notes were changed somewhere else, so this change was not saved. Open the lecture again to see the latest notes.";
export const NO_NOTE = "This note is no longer there. Open the lecture again to see the latest notes.";

/* 8 letters and digits (db.ts randomId; not imported from there, which imports this module). */
const ALPHA = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const randomId = () => [...randomBytes(8)].map(b => ALPHA[b % ALPHA.length]).join("");

/* Every point gets an id of its own, kept from then on: by the edits, by slides added later (notes/slides.ts keeps every
   field of a point) and in a saved copy. Ids are unique within their lecture. Changes `d` and returns it. */
export function giveIds(d: Detail) {
  const used = new Set<string>();
  for (const s of d.sections) for (const p of s.points) if (p.id) used.add(p.id);
  for (const s of d.sections) for (const p of s.points) if (!p.id) { let id: string; do id = randomId(); while (used.has(id)); used.add(id); p.id = id; }
  return d;
}
export const newPointId = (d: Detail) => { let id: string; do id = randomId(); while (d.sections.some(s => s.points.some(p => p.id === id))); return id; };

export interface At { si: number; pi: number; p: Point }

/* The point an edit means. The front end names it by section and place; with notes2 also by `id` (when the point has
   one) and `expect`, the first 60 characters it believes the point has. An id that is found wins over the place, so a
   point added on another device does not make an edit land on its neighbour. A point that is not there is a 404; one
   whose text does not start as expected was changed on another device, a 409, and nothing is changed. */
export function findPoint(d: Detail, b: { section: number; index: number; id?: string; expect?: string }): At {
  let at: At | null = null;
  if (b.id) {
    d.sections.forEach((s, si) => s.points.forEach((p, pi) => { if (p.id === b.id) at = { si, pi, p }; }));
    if (!at) fail(409, CHANGED);
  } else {
    const p = d.sections[b.section]?.points[b.index];
    if (!p) fail(404, NO_NOTE);
    at = { si: b.section, pi: b.index, p: p! };
  }
  if (b.expect !== undefined && at!.p.text.slice(0, EXPECT_CHARS) !== b.expect.slice(0, EXPECT_CHARS)) fail(409, CHANGED);
  return at!;
}

/* A text change. The first change of a point Halfold wrote keeps what it wrote (orig) and marks it edited; changing it
   back to that text ("Restore what Halfold wrote") clears both. The student's own points have no original. */
export function setText(p: Point, text: string) {
  if (text === p.text) return false;
  if (!p.mine) {
    const orig = p.orig ?? p.text;
    if (text === orig) { delete p.orig; delete p.edited; }
    else { p.orig = orig; p.edited = true; }
  }
  p.text = text;
  return true;
}

/* The notes as a reader of a shared link sees them, and as a saved copy keeps them: without the owner's stars and
   without what Halfold wrote before the owner changed it (orig, edited). Their own points stay, as before. */
export function publicPoint(p: Point): Point {
  const { star: _s, edited: _e, orig: _o, ...rest } = p;
  return rest;
}
export const publicSections = (d: Detail) => d.sections.map(s => ({ ...s, points: s.points.map(publicPoint) }));

/* The flashcards marked as known after card `removed` is deleted: that one goes, the ones after it move up one. */
export const knownAfterDelete = (known: number[], removed: number) => known.filter(i => i !== removed).map(i => i > removed ? i - 1 : i);
