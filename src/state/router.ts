/* ---------- router ----------
   Hash routes, the same addresses as sidenote.html: #/, #/signin, #/home, #/courses, #/course/:id, #/lecture/:id,
   #/s/:id, #/new, #/live, #/pack/:id, #/review, #/settings, #/find and #/find/:courseId (Find in your notes), and the public #/help and #/privacy. route() keeps the original sign-in guard, data loading and
   race handling: routeSeq makes sure only the newest navigation draws its result.
   #/welcome is the profile and consents asked once after the first sign-in (pages/Profile.tsx): as in the designers'
   draft, a visit to the home page leads there while needsWelcome() says so.
   The billing pages of 2026-11-26 (pages/Plan.tsx, pages/Pricing.tsx): #/plan (signed in), and the public #/pricing and
   #/terms. #/r/CODE is a classmate's link: someone not signed in gets the sign-in page with the code filled in as the
   invite code (our server takes a promo code as one when signing in by email), and the code is used once after signing
   in (features/billing.ts useSavedPromo); someone signed in goes to #/plan, with the code in the promo code field. */
import { api } from "../api/api";
import { bump } from "../lib/bus";
import { plStop } from "../features/player/player";
import { live } from "../features/recording/recorder";
import { resumeWatch, watchSlides } from "../features/notes/watch";
import { watchPack } from "../features/packWatch";
import { closeModal } from "./overlay";
import { R, S, auth, can, findPoint, lecture, rv, session, setPendingPlace, setPendingPoint, setPendingPos, pendingPlace, pendingPoint, pendingPos, state, view } from "./app";
import { needsWelcome } from "../pages/Profile";
import { PROMO_RE, keepPromo, useSavedPromo } from "../features/billing";
import { commitActive, drained, editPref, flushDel } from "../features/notes/edit";
import { startFind } from "../features/find";

export const PUBLIC = ["", "s", "signin", "help", "privacy", "pricing", "terms", "r"];
/* Edit notes on a lecture: on by default with a mouse when notes are edited in place (notes2); the dialogs otherwise start off. */
const editStart = () => can("notes2") && editPref();
let routeSeq = 0;

export async function route() {
  closeModal(); commitActive(); flushDel();   // what was being typed into a note, and a deleted note waiting for Undo, are sent first
  const h = location.hash.replace(/^#\/?/, ""), parts = h.split("/"), a = parts[0] || "", b = parts[1] ? decodeURIComponent(parts[1]) : "";
  if (a === "r") { const c = PROMO_RE.test(b) ? b.toUpperCase() : ""; if (c) { keepPromo(c, !!S.token); if (!S.token) Object.assign(auth, { code: c, link: c }); }
    location.hash = S.token ? "#/plan" : "#/signin"; return; }
  if (!PUBLIC.includes(a) && !S.token) { S.next = location.hash; location.hash = "#/signin"; return; }
  if (a === "signin" && S.token) { location.hash = "#/home"; return; }
  if (a === "live" && !live.active) { location.hash = "#/new"; return; }
  const changed = R.a !== a || R.b !== b; Object.assign(R, { a, b }); const seq = ++routeSeq; S.error = null;
  if (changed) { plStop(); window.scrollTo(0, 0); if (a === "lecture" || a === "s") Object.assign(state, { tab: "notes", hit: null, pos: pendingPos || 0, fc: 0, flip: false, known: new Set(), qi: 0, picked: null, score: 0, done: false, onlyOff: false, zh: !!S.settings.zhDefault, tq: "", edit: editStart(), order: null, wrong: [], found: null, goFound: false, ask: null, closed: new Set(), onlyKey: false, actP: null, focusP: null, focusKey: null, goto: null }); setPendingPos(0); }
  const hit = changed && a === "lecture" && pendingPoint && pendingPoint.lecture === b ? pendingPoint : null; setPendingPoint(null);
  const place = changed && a === "lecture" ? pendingPlace : null; setPendingPlace(null);   // a topic or a line of the transcript opened from Find
  const needHome = !PUBLIC.includes(a) && !S.homeLoaded, needLec = a === "lecture" && !(b in S.detail), needSh = a === "s" && !S.shared[b], needPack = a === "pack" && !S.pack[b], needRev = a === "review" && (changed || rv.fresh);
  /* While loading: the app's frame with a skeleton, or an empty public frame with one. */
  if (needHome || needLec || needSh || needPack || needRev) { view.loader = S.homeLoaded && !PUBLIC.includes(a) ? "shell" : "center"; bump(); }
  try {
    /* reviewCount comes with it when the server counts the cards; a count made by the Review page stays when it does not. */
    if (needHome) { const r = await api.getHome(); Object.assign(S, r); S.settings = r.settings || S.settings; S.homeLoaded = true; S.features = r.features || []; session.save(); if (a === "lecture" || a === "s") { state.zh = !!S.settings.zhDefault; if (changed) state.edit = editStart(); }
      S.schoolGuess = r.schoolGuess || null; S.billing = r.billing || null;
      await useSavedPromo();   // a code from a classmate's link, once there is an account to put it on
      S.lectures.forEach(l => { if (l.status === "processing") resumeWatch(l.id); }); }   // notes still being written (after a reload, say) are checked in the background
    if (needLec) { await drained(); const r = await api.getLecture(b); S.detail[b] = r.detail; const i = S.lectures.findIndex(x => x.id === b); if (i < 0) S.lectures.unshift(r.lecture); else S.lectures[i] = r.lecture; }
    /* Processing with notes already there: slides added later are being matched to them (the notes stay readable). */
    if (a === "lecture") { const l = lecture(b); if (l && l.status === "processing") { if (S.detail[b]) watchSlides(b); else resumeWatch(b); } }
    if (needSh) S.shared[b] = await api.getShared(b);
    if (needPack) { S.pack[b] = await api.getReviewPack(b); if (S.pack[b]!.status === "processing") watchPack(b); }   // still being made (after a reload, say)
    /* Review: every card not known yet, from the server, on each visit (cards known on a lecture page meanwhile drop out). */
    if (needRev) { rv.fresh = true; const r = await api.getReview(); rv.fresh = false; Object.assign(rv, { cards: r.cards, i: 0, flip: false, known: 0, total: r.cards.length }); S.reviewCount = r.cards.length; }   // fresh until it loads: "Try again" after a failure asks again
    if (changed && a === "lecture" && S.detail[b] && S.detail[b]!.progress) state.known = new Set(S.detail[b]!.progress!.known || []);
    if (hit && S.detail[b]) { state.found = findPoint(S.detail[b]!, hit); state.goFound = !!state.found; }
    if (place && S.detail[b]) { if (place.sec != null) { state.closed.delete(place.sec); state.goto = "sec-" + place.sec; }
      if (place.said != null) Object.assign(state, { tab: "transcript", hit: place.said, pos: place.said, goto: "seg-" + place.said });
      if (place.tq) Object.assign(state, { tab: "transcript", tq: place.tq }); }
  } catch (e) { S.error = (e as Error).message || String(e); }
  if (a === "find" && changed && seq === routeSeq) startFind(b);
  if (a === "home" && !S.error && needsWelcome() && seq === routeSeq) { location.hash = "#/welcome"; return; }   // first visit to the home page: ask who they are, once
  if (seq === routeSeq) { view.loader = null; bump();
    /* After moving to another page, the focus goes to the page itself (#main), for screen readers and the keyboard; not on
       the first page drawn after opening Halfold. */
    if (changed && drawn) { const m = document.getElementById("main"); if (m) m.focus({ preventScroll: true }); }
    if (a === "find" && changed) { const i = document.getElementById("findq") as HTMLInputElement | null; if (i && !("ontouchstart" in window)) { i.focus(); i.select(); } }   // straight to typing, except on a touch screen (the keyboard would cover the page)
    drawn = true; }
}
let drawn = false;
