/* GET /search?find=1 (API-CHANGES.md section 18): the designer's "find in notes" page (#/find, #/find/<course>). It used to
   fetch up to 80 lectures one by one and look through them in the browser; this does the same looking on the server, the
   same way: every word of the query in one point (its text or its Chinese explanation), one topic title or one line of
   the transcript, in any order, any case, Simplified or Traditional (notes/zh.ts findPatterns). A lecture whose title has
   every word is found too, with no places of its own. */
import type { Detail, NoteHit, SearchReply } from "../../src/types";
import { findPatterns, zhForms } from "./notes/zh";

/* The page shows 6 places a lecture and links "+ n more in this lecture" to the lecture's own transcript search. */
export const PLACES_SHOWN = 6, MAX_LECTURES = 80;

export interface FindLecture { id: string; title: string; kind?: Detail["kind"]; sections: Detail["sections"]; transcript: Detail["transcript"] }

/* lectures: newest first. Places in a lecture: its topics, then its notes in their order, then the transcript. */
export function findInNotes(lectures: Iterable<FindLecture>, q: string): SearchReply {
  const words = findPatterns(q.slice(0, 200));
  const found: SearchReply = { results: [], lectures: [] };
  if (!words.length) return found;
  const has = (text: string) => words.every(w => w.test(text)), hasAny = (text: string) => words.some(w => w.test(text));

  for (const l of lectures) {
    const places: NoteHit[] = [];
    l.sections.forEach((s, section) => {
      if (s.title && has(s.title)) places.push({ lecture: l.id, kind: "topic", text: s.title, t: l.kind === "slides" || typeof s.start !== "number" ? null : s.start, section });
    });
    l.sections.forEach((s, section) => (s.points || []).forEach((p, index) => {
      if (!p.text) return;
      const tr = zhForms(p), zh = tr.zhHans && tr.zhHant ? tr.zhHans + "\n" + tr.zhHant : "";
      if (!has(zh ? p.text + "\n" + zh : p.text)) return;
      places.push({
        lecture: l.id, kind: "note", text: p.text, t: typeof p.t === "number" ? p.t : null, section, index, ...(p.id ? { id: p.id } : {}),
        /* The explanation comes with it when a word was found there, so the page can show the line that matched. */
        ...(zh && hasAny(zh) ? { zhHans: tr.zhHans, zhHant: tr.zhHant } : {}),
        off: !!p.off, mine: !!p.mine, star: !!p.star
      });
    }));
    for (const line of l.transcript || []) if (line.text && has(line.text)) places.push({ lecture: l.id, kind: "said", text: line.text, t: line.t });

    if (!places.length && !has(l.title)) continue;
    if (found.lectures!.length === MAX_LECTURES) { found.more = true; break; }
    found.lectures!.push({ lecture: l.id, n: places.length });
    found.results.push(...places.slice(0, PLACES_SHOWN));
  }
  return found;
}
