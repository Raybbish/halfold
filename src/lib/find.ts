/* ---------- Find in your notes: the matching rules ----------
   The designer's runFind() (67-find.js), which our server follows for GET /search?find=1 (API-CHANGES.md 18): every word
   of the query in the same place (a note's text and its explanation count as one place), in any order, any case; three
   kinds of places (notes, topic titles, lines of the transcript); a lecture whose title has every word is found even with
   nothing inside (n 0); at most 6 places a lecture and 80 lectures, newest first.
   The Simplified and Traditional forms of a character count as the same character. The server knows every character
   (OpenCC); here only the characters of src/i18n/t2s.ts are known, which is enough for the sample build and for marking
   the words found in what the server sent. */
import type { Detail, Lecture, NoteHit, SearchReply } from "../types";
import { T2S_CH } from "../i18n/t2s";

const one = (ch: string) => { const l = ch.toLowerCase(); return T2S_CH[l] || T2S_CH[ch] || l; };
/* Lower case and Simplified, one character at a time. */
export const findNorm = (s: string | null | undefined) => { let o = ""; for (const ch of String(s || "")) o += one(ch); return o; };
/* The query as the server reads it: its first 200 characters, split at white space. */
export const findWords = (q: string) => findNorm(q.slice(0, 200)).split(/\s+/).filter(Boolean);

/* The text cut into pieces, each one marked when it is part of a word found (for <mark>). Matched on the normalised text
   and mapped back character by character, so nothing is lost and nothing typed in the box can become markup. */
export function findMarks(text: string, words: string[]): [string, boolean][] {
  const chars = Array.from(String(text || "")), at: number[] = []; let norm = "";
  chars.forEach((ch, i) => { const n = one(ch); for (let k = 0; k < n.length; k++) at.push(i); norm += n; });
  const on = new Array(chars.length).fill(false);
  words.forEach(w => { if (!w) return; let i = norm.indexOf(w); while (i >= 0) { for (let k = i; k < i + w.length; k++) on[at[k]] = true; i = norm.indexOf(w, i + 1); } });
  const out: [string, boolean][] = []; chars.forEach((ch, i) => { const last = out[out.length - 1]; if (last && last[1] === on[i]) last[0] += ch; else out.push([ch, on[i]]); });
  return out;
}

export const PER_LECTURE = 6, MAX_LECTURES = 80;

/* The same search over lectures held in the browser (the sample build). lectures: newest first. */
export function findLocal(lectures: Lecture[], details: Record<string, Detail | null | undefined>, q: string, courseId?: string): SearchReply {
  const words = findWords(q); if (!words.length) return { results: [], lectures: [] };
  const hit = (s: string) => { const x = findNorm(s); return words.every(w => x.includes(w)); };
  const results: NoteHit[] = [], found: { lecture: string; n: number }[] = [];
  const pool = lectures.filter(l => (!courseId || l.course === courseId) && details[l.id]);
  for (const l of pool) {
    const d = details[l.id]!, hits: NoteHit[] = [], pack = d.kind === "slides";
    d.sections.forEach((s, si) => { if (hit(s.title)) hits.push({ lecture: l.id, kind: "topic", text: s.title, t: pack ? null : s.start, section: si }); });
    d.sections.forEach((s, si) => s.points.forEach((p, pi) => { const zh = [p.zhHans, p.zhHant, p.zh].filter(Boolean).join("\n");
      if (!hit(p.text + "\n" + zh)) return;
      const inZh = !!zh && words.some(w => findNorm(zh).includes(w)), hans = p.zhHans || p.zh, hant = p.zhHant || p.zh;
      hits.push({ lecture: l.id, kind: "note", text: p.text, t: p.t, section: si, index: pi, ...(p.id ? { id: p.id } : {}), ...(inZh && hans ? { zhHans: hans } : {}), ...(inZh && hant ? { zhHant: hant } : {}), off: !!p.off, mine: !!p.mine, star: !!p.star }); }));
    d.transcript.forEach(s => { if (hit(s.text)) hits.push({ lecture: l.id, kind: "said", text: s.text, t: s.t }); });
    if (!hits.length && !hit(l.title)) continue;
    if (found.length === MAX_LECTURES) return { results, lectures: found, more: true };
    found.push({ lecture: l.id, n: hits.length }); results.push(...hits.slice(0, PER_LECTURE));
  }
  return { results, lectures: found };
}
