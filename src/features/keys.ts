/* ---------- My key points ----------
   The designer's 2026-11-26 round (keysPage() and loadKeys() in its 66-keys.js): every note the student starred in one
   course (star, notes2), on one sheet to print before an exam, at #/keys/<course id>. The stars live in each lecture's
   notes, so the lectures of the course that have notes are read here, four at a time; a lecture already opened in this
   visit is not read again (its notes, starred on the lecture page, are kept up to date there). At most the newest 60,
   as in the designer's draft. A lecture that does not load is left out. */
import type { Lecture, Point } from "../types";
import { api } from "../api/api";
import { S } from "../state/app";

export interface KeyPoint { p: Point; si: number; pi: number }
export interface KeyGroup { l: Lecture; topics: { title: string; pts: KeyPoint[] }[]; n: number }

const MAX_LECTURES = 60;
/* The lectures with notes, as Find in your notes looks through them; newest first, as the server lists them. */
const withNotes = (courseId: string) => S.lectures.filter(l => l.course === courseId && l.status !== "processing" && l.status !== "recording" && l.status !== "failed").slice(0, MAX_LECTURES);

export async function loadKeys(courseId: string) {
  const ls = withNotes(courseId).filter(l => !(l.id in S.detail));
  for (let i = 0; i < ls.length; i += 4) await Promise.all(ls.slice(i, i + 4).map(async l => { try { S.detail[l.id] = (await api.getLecture(l.id)).detail; } catch (e) { /* left out */ } }));
}

/* The starred notes, by lecture from the first one to the newest, and within a lecture by topic, in the notes' order. */
export function keyGroups(courseId: string): KeyGroup[] {
  return withNotes(courseId).slice().reverse().map(l => { const d = S.detail[l.id]; if (!d) return null;
    const topics = d.sections.map((s, si) => ({ title: s.title, pts: s.points.map((p, pi) => ({ p, si, pi })).filter(x => x.p.star) })).filter(x => x.pts.length);
    return topics.length ? { l, topics, n: topics.reduce((a, x) => a + x.pts.length, 0) } : null; }).filter((g): g is KeyGroup => !!g);
}
