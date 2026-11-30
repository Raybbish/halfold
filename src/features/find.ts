/* ---------- Find in your notes (#/find, #/find/<course id>) ----------
   The designer's page of 2026-11-26 (67-find.js), searching on the server: GET /search?find=1 (API-CHANGES.md 18), one
   request each time typing pauses (180 ms, as in the design), for every lecture or one course. A reply that arrives
   after the query or the course changed is dropped. What was typed stays for the rest of the visit, so coming back from a
   lecture shows the same results. */
import { api } from "../api/api";
import { refresh } from "../lib/bus";
import type { SearchReply } from "../types";

export const PAUSE_FIND = 180;
/* q: the text in the box. scope: the course, "" for every lecture. res: the reply for (resQ, resScope). */
export const fd = { q: "", scope: "", res: null as SearchReply | null, resQ: "", resScope: "", busy: false, err: "", timer: 0, seq: 0 };
const key = (q: string) => q.trim().replace(/\s+/g, " ");

/* Opening the page (router.ts): the course it is for, and a search right away for text already in the box (typed on the
   home page or the course page, or left from before). */
export function startFind(scope: string) { fd.scope = scope || ""; if (key(fd.q) && (key(fd.q) !== fd.resQ || fd.scope !== fd.resScope)) run(); }
export function findInput(v: string) { fd.q = v; window.clearTimeout(fd.timer); fd.timer = window.setTimeout(run, PAUSE_FIND); }

async function run() {
  window.clearTimeout(fd.timer); const q = key(fd.q), scope = fd.scope, my = ++fd.seq;
  if (!q) { Object.assign(fd, { res: null, resQ: "", busy: false, err: "" }); refresh(); return; }
  fd.busy = true; refresh();
  try { const r = await api.findInNotes(q, scope || undefined); if (my !== fd.seq) return; Object.assign(fd, { res: r, resQ: q, resScope: scope, busy: false, err: "" }); }
  catch (e) { if (my !== fd.seq) return; Object.assign(fd, { res: null, resQ: q, resScope: scope, busy: false, err: (e as Error).message || "Request failed" }); }
  refresh();   // in place, so the box keeps focus
}
