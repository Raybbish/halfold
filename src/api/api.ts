/* Every network call goes through `api`. Each function has a mock branch (answers from DATA) and a real branch
   (calls http()). Keep the return shapes and the screens need no other change. Paths are suggestions, see
   reference/INTEGRATION.md section 2. */
import { CONFIG } from "../config";
import { wait } from "../lib/helpers";
import { S } from "../state/app";
import { http, form1, upload, type UploadOptions } from "./http";
import { DATA, fakeUpload, fileUnderSlides, mockSlides, samplePack, withoutSlides } from "./mock";
import { MOCK_REF, demoState, mockBill, mockBilling, mockRefusal, type DemoState } from "./mockBilling";
import type {
  AskReply, BillingView, CatchUpReply, ChunkReply, Course, Flashcard, Home, Lecture, LectureReply, Mark, NewLecture, NewPointAt, PackHint, PackQuestion, PackTopic, Point, PointChange, PointSure, ProfileReply,
  ProfileUpdate, ProgressUpdate, ReviewPack, ReviewReply, SearchReply, SessionReply, SettingsUpdate, SharedReply, StatusReply, Upcoming, UrlReply
} from "../types";
import { findLocal } from "../lib/find";

const L = (id: string) => "/lectures/" + encodeURIComponent(id);

/* Sample build: the flashcards not marked as known, from every lecture with notes (what GET /review answers). */
/* A payment started: url is Stripe's page to send the student to, null when the server has no payments set up. demo: the
   sample build changed what the plan screens show, and nothing was charged. */
export type PayReply = UrlReply & { demo?: boolean };
const mockErr = (status: number, message: string) => Object.assign(new Error(message), { status });

const mockReview = (): ReviewReply["cards"] => DATA.lectures.flatMap(l => { const d = DATA.details[l.id], known = (d && d.progress && d.progress.known) || [];
  return d ? d.flashcards.map((c, index) => ({ lectureId: l.id, lecture: l.title, index, q: c.q, a: c.a })).filter(c => !known.includes(c.index)) : []; });

export const api = {
  /* POST /session {inviteCode, name} -> {token, user:{name}} */
  async signIn(inviteCode: string, name: string): Promise<SessionReply> {
    if (!CONFIG.USE_MOCK) return http("POST", "/session", { inviteCode, name }, true);
    await wait(400); if (!inviteCode.trim()) throw new Error("Enter your invite code.");
    return { token: "mock-token", user: { name: name.trim() || DATA.user.name } };
  },
  /* POST /session/code {email}   SIGN_IN "email": sends a 6-digit code to the address (added in backend phase 4) */
  async sendCode(email: string): Promise<null> {
    if (!CONFIG.USE_MOCK) return http("POST", "/session/code", { email }, true);
    await wait(400); if (!/^\S+@\S+\.\S+$/.test(email.trim())) throw new Error("Enter your email address."); return null;
  },
  /* POST /session {email, code, name, inviteCode} -> {token, user:{name}}   403 = an email new to Halfold: ask for the invite code */
  async signInWithCode(email: string, code: string, name: string, inviteCode: string): Promise<SessionReply> {
    if (!CONFIG.USE_MOCK) return http("POST", "/session", { email, code, name, inviteCode }, true);
    await wait(400); if (!/^\d{6}$/.test(code.replace(/\s+/g, ""))) throw new Error("Enter the 6-digit code from the email.");
    return { token: "mock-token", user: { name: name.trim() || DATA.user.name } };
  },
  /* GET /home -> {user, courses[], lectures[], upcoming[], week, settings, usage, today?, billing?}   billing: the plan and
     recording time (sample build: api/mockBilling.ts) */
  async getHome(): Promise<Home> {
    if (!CONFIG.USE_MOCK) return http("GET", "/home");
    await wait(250);
    return { user: { ...(S.user || DATA.user), profile: DATA.profile ? { ...DATA.profile } : null }, courses: DATA.courses.slice(), lectures: DATA.lectures.slice(), upcoming: DATA.upcoming.slice() as Home["upcoming"], week: DATA.week, settings: { ...DATA.settings },
      usage: { minutesToday: DATA.user.minutesToday, minutesLimit: DATA.user.minutesLimit }, today: "2026-11-11", billing: mockBilling() };   // no reviewCount: tests/api-parity.js keeps this answer as sidenote.html gave it (billing aside); opening Review counts the cards
  },
  /* POST /courses {code, name} -> course */
  async addCourse(code: string, name: string): Promise<Course> {
    if (!CONFIG.USE_MOCK) return http("POST", "/courses", { code, name });
    const c = { id: code.toLowerCase().replace(/\W+/g, "") + Date.now().toString(36).slice(-3), code, name }; DATA.courses.push(c); return c;
  },
  /* GET /lectures/:id -> {lecture, detail|null}   detail is null while notes are still being written. detail.audio = {url} is the kept recording */
  async getLecture(id: string): Promise<LectureReply> {
    if (!CONFIG.USE_MOCK) return http("GET", "/lectures/" + encodeURIComponent(id));
    await wait(200); const l = DATA.lectures.find(x => x.id === id); if (!l) throw new Error("This lecture does not exist.");
    return { lecture: l, detail: DATA.details[id] || null };
  },
  /* GET /shared/:id (no sign-in) -> {lecture, course, detail, sharedBy}   A signed-in reader's token is sent: the server
     counts them as a reader of that course (enough readers make recording it free, API-CHANGES.md 19). */
  async getShared(id: string): Promise<SharedReply> {
    if (!CONFIG.USE_MOCK) return http("GET", "/shared/" + encodeURIComponent(id), undefined, "reader");
    await wait(200); const l = DATA.lectures.find(x => x.id === id); if (!l || !DATA.details[id] || l.unshared) throw new Error("This link is no longer shared.");
    return { lecture: l, course: DATA.courses.find(c => c.id === l.course), detail: DATA.details[id], sharedBy: DATA.user.name };
  },
  /* POST /lectures {courseId, title, language, source:"record"|"tab"|"upload"|"link"|"slides"} -> lecture   "slides": a study
     pack from the slide deck alone (POST /lectures/:id/slides, then finish); a recording added later makes it an upload */
  async createLecture(p: NewLecture): Promise<Lecture> {
    if (!CONFIG.USE_MOCK) return http("POST", "/lectures", p);
    const no = p.source !== "slides" ? mockRefusal(p.courseId) : null; if (no) throw no;   // the sample plan page can use the week's free time up
    const l: Lecture = { id: "lec-" + Date.now().toString(36), course: p.courseId, title: p.title || "Untitled lecture", date: "Today", duration: 0, status: "recording", ...(p.source === "slides" ? { source: p.source } : {}) };
    DATA.lectures.unshift(l); DATA.feed = 0; return l;
  },
  /* POST /lectures/:id/chunks (multipart: audio, seq) -> {segments:[{t,text}], alerts:[{t,kind,text}]} */
  async uploadChunk(id: string, blob: Blob, seq: number): Promise<ChunkReply> {
    if (!CONFIG.USE_MOCK) return http("POST", "/lectures/" + id + "/chunks", form1("audio", blob, { seq }));
    return { segments: [], alerts: [] };
  },
  /* POST /lectures/:id/recording (multipart: file)   opts: progress reports and cancelling, see UploadOptions */
  async uploadRecording(id: string, file: File, opts: UploadOptions = {}): Promise<null> { if (!CONFIG.USE_MOCK) return upload("/lectures/" + id + "/recording", form1("file", file), opts); await fakeUpload(file.size, 900, opts); return null; },
  /* POST /lectures/:id/slides (multipart: file, PDF) */
  async uploadSlides(id: string, file: File, opts: UploadOptions = {}): Promise<null> { if (!CONFIG.USE_MOCK) return upload("/lectures/" + id + "/slides", form1("file", file), opts); await fakeUpload(file.size, 300, opts);
    /* Slides for a lecture that already has notes: the notes are filed under them, so the lecture is processing again. */
    mockSlides.add(id); const l = DATA.lectures.find(x => x.id === id), d = DATA.details[id]; if (l && d && !d.slides.length) l.status = "processing"; return null; },
  /* POST /lectures/:id/link {url} */
  async attachLink(id: string, url: string): Promise<null> { if (!CONFIG.USE_MOCK) return http("POST", "/lectures/" + id + "/link", { url }); await wait(600); return null; },
  /* POST /lectures/:id/catch-up -> {points:[string]}   summary of the last five minutes of a live recording */
  async catchUp(id: string, seen: number[]): Promise<CatchUpReply> {
    if (!CONFIG.USE_MOCK) return http("POST", "/lectures/" + id + "/catch-up");
    await wait(700); const pts = DATA.detail.sections.flatMap(s => s.points).filter(p => seen.includes(p.t as number)).slice(-3).map(p => p.text);
    return { points: pts.length ? pts : ["Nothing to summarise yet. The lecturer has only covered announcements."] };
  },
  /* POST /lectures/:id/marks {t, kind:"important"|"lost"}   a moment marked while recording; it comes back in detail.marks.
     Sample build: nothing to send it to (the lecture page reads the copy kept in this browser). */
  async addMark(id: string, m: Mark): Promise<null> { if (!CONFIG.USE_MOCK) return http("POST", "/lectures/" + encodeURIComponent(id) + "/marks", m); return null; },
  /* POST /lectures/:id/ask {question} -> {answer, refs:[{t, text}]}   refs: the lines of the transcript the answer rests on.
     Sample build: no model, so no answer: the lines that mention the words of the question. */
  async ask(id: string, question: string): Promise<AskReply> {
    if (!CONFIG.USE_MOCK) return http("POST", "/lectures/" + encodeURIComponent(id) + "/ask", { question });
    await wait(300); const d = DATA.details[id]; if (!d) throw new Error("This lecture has no notes yet.");
    const stop = new Set(["what", "the", "and", "for", "was", "did", "does", "how", "why", "with", "that", "this", "are", "about", "lecturer", "say", "said", "mean", "means"]);
    const words = (question.toLowerCase().match(/[a-z0-9]{3,}|[\u4e00-\u9fff]{2,}/g) || []).filter(w => !stop.has(w));
    const pool = d.transcript.length ? d.transcript : d.sections.flatMap(s => s.points).filter(p => p.t != null).map(p => ({ t: p.t as number, text: p.text }));
    const refs = words.length ? pool.map(s => ({ s, n: words.filter(w => s.text.toLowerCase().includes(w)).length })).filter(x => x.n).sort((a, b) => b.n - a.n || a.s.t - b.s.t).slice(0, 4).sort((a, b) => a.s.t - b.s.t).map(x => ({ t: x.s.t, text: x.s.text })) : [];
    return { answer: "", refs };
  },
  /* GET /review -> {cards:[{lectureId, lecture, index, q, a}]}   every flashcard not marked as known, from every lecture */
  async getReview(): Promise<ReviewReply> { if (!CONFIG.USE_MOCK) return http("GET", "/review"); await wait(200); return { cards: mockReview() }; },
  /* PUT /lectures/:id/cards/known {index, known}   one card, from the Review page; the quiz score stays */
  async setCardKnown(id: string, index: number, known: boolean): Promise<null> {
    if (!CONFIG.USE_MOCK) return http("PUT", "/lectures/" + encodeURIComponent(id) + "/cards/known", { index, known });
    const d = DATA.details[id]; if (d) { const k = new Set((d.progress && d.progress.known) || []); if (known) k.add(index); else k.delete(index); d.progress = { known: [...k].sort((a, b) => a - b) }; } return null;
  },
  /* POST /lectures/:id/finish {duration} -> {status} */
  async finishLecture(id: string, duration: number): Promise<StatusReply> {
    if (!CONFIG.USE_MOCK) return http("POST", "/lectures/" + id + "/finish", { duration });
    let l = DATA.lectures.find(x => x.id === id); if (!l) { l = { id, course: DATA.courses[0].id, title: "Recovered recording", date: "Today" }; DATA.lectures.unshift(l); } l.status = "processing"; if (l.source !== "slides") l.duration = 5400; return { status: "processing" };
  },
  /* GET /lectures/:id/status -> {status:"processing"|"ready"|"failed"} */
  async getStatus(id: string): Promise<StatusReply> {
    if (!CONFIG.USE_MOCK) return http("GET", "/lectures/" + id + "/status");
    await wait(1500); const l = DATA.lectures.find(x => x.id === id); if (l) l.status = "ready";
    const prev = DATA.details[id];   // notes with slides stay; slides sent later are filed in; no slides sent: notes without slides
    /* A study pack from the slides alone is the sample lecture as a pack; a recording added to a pack gives the full notes, with its slides. */
    DATA.details[id] = l && l.source === "slides" ? samplePack(DATA.detail) : prev && prev.kind === "slides" ? DATA.detail
      : prev && prev.slides.length ? prev : mockSlides.has(id) ? (prev ? fileUnderSlides(prev) : DATA.detail) : withoutSlides(DATA.detail); return { status: "ready" };
  },
  /* POST /lectures/:id/retry -> {status}   write the notes again from the kept recording, after status "failed" */
  async retryLecture(id: string): Promise<StatusReply> {
    if (!CONFIG.USE_MOCK) return http("POST", "/lectures/" + id + "/retry");
    const l = DATA.lectures.find(x => x.id === id); if (l) l.status = "processing"; return { status: "processing" };
  },
  /* POST /lectures/:id/share -> {url} */
  async createShareLink(id: string): Promise<UrlReply> { if (!CONFIG.USE_MOCK) return http("POST", "/lectures/" + id + "/share"); const l = DATA.lectures.find(x => x.id === id), url = location.href.split("#")[0] + "#/s/" + id; if (l) { l.shareUrl = url; l.unshared = false; } return { url }; },
  /* DELETE /lectures/:id/share   the old link must stop working */
  async revokeShareLink(id: string): Promise<null> { if (!CONFIG.USE_MOCK) return http("DELETE", "/lectures/" + id + "/share"); const l = DATA.lectures.find(x => x.id === id); if (l) { l.shareUrl = null; l.unshared = true; } return null; },
  /* POST /shared/:id/save -> lecture   a signed-in reader keeps a copy of shared notes */
  async saveShared(id: string): Promise<Lecture> { if (!CONFIG.USE_MOCK) return http("POST", "/shared/" + encodeURIComponent(id) + "/save"); const src = DATA.lectures.find(x => x.id === id)!, l = { ...src, id: "lec-" + Date.now().toString(36), shareUrl: null }; DATA.lectures.unshift(l); DATA.details[l.id] = DATA.details[id]; return l; },
  /* ---------- editing notes and flashcards (API-CHANGES.md 17) ----------
     The calls a server has had all along take only {section, index, text}, {section, text} and {section, index}; the
     fields and calls marked notes2 are used only when GET /home lists "notes2" in features (features/notes/edit.ts).
     Sample build: the page changes the notes it shows, which are the sample data itself, so there is nothing to send. */
  /* PATCH /lectures/:id/points {section, index, text} -> the point as it now is (our server; an older one sends nothing).
     notes2: {star} or {tr} instead of {text}, and expect and id (PointSure). */
  async updatePoint(id: string, section: number, index: number, p: PointChange & PointSure): Promise<Point | null> { if (!CONFIG.USE_MOCK) return http("PATCH", L(id) + "/points", { section, index, ...p }); await wait(200); return null; },
  /* POST /lectures/:id/points {section, text} -> point, last in its topic. notes2: o = {index, t, slide} */
  async addPoint(id: string, section: number, text: string, o?: NewPointAt): Promise<Point> { if (!CONFIG.USE_MOCK) return http("POST", L(id) + "/points", { section, text, ...(o || {}) }); await wait(200);
    return { t: o && o.t != null ? o.t : null, text, mine: true, off: false, slide: o && o.slide != null ? o.slide : null }; },
  /* DELETE /lectures/:id/points {section, index}. notes2: o = {expect, id} */
  async deletePoint(id: string, section: number, index: number, o?: PointSure): Promise<null> { if (!CONFIG.USE_MOCK) return http("DELETE", L(id) + "/points", { section, index, ...(o || {}) }); await wait(200); return null; },
  /* notes2: POST /lectures/:id/points/move {section, index, toSection, toIndex, expect, id}. toIndex is the place in the
     target topic once the point has been taken out. */
  async movePoint(id: string, section: number, index: number, toSection: number, toIndex: number, o?: PointSure): Promise<null> { if (!CONFIG.USE_MOCK) return http("POST", L(id) + "/points/move", { section, index, toSection, toIndex, ...(o || {}) }); await wait(200); return null; },
  /* notes2: PATCH /lectures/:id/sections {section, title} */
  async updateSection(id: string, section: number, title: string): Promise<null> { if (!CONFIG.USE_MOCK) return http("PATCH", L(id) + "/sections", { section, title }); await wait(200); return null; },
  /* notes2: PATCH /lectures/:id {summary: ["...", "..."]}, the lines of "In short" */
  async updateSummary(id: string, summary: string[]): Promise<null> { if (!CONFIG.USE_MOCK) return http("PATCH", L(id), { summary }); await wait(200); return null; },
  /* POST /lectures/:id/cards {q, a} -> card, last. notes2: t, the moment of the lecture it is about */
  async addCard(id: string, c: Flashcard): Promise<Flashcard> { if (!CONFIG.USE_MOCK) return http("POST", L(id) + "/cards", c); await wait(200); return { ...c }; },
  /* notes2: PATCH /lectures/:id/cards {index, q, a} -> card, in its place */
  async updateCard(id: string, index: number, c: { q: string; a: string }): Promise<Flashcard | null> { if (!CONFIG.USE_MOCK) return http("PATCH", L(id) + "/cards", { index, ...c }); await wait(200); return null; },
  /* DELETE /lectures/:id/cards {index}. The cards after it move up one place, and so do the ones marked as known. */
  async deleteCard(id: string, index: number): Promise<null> { if (!CONFIG.USE_MOCK) return http("DELETE", L(id) + "/cards", { index }); await wait(200); return null; },
  /* POST /lectures/:id/feedback {text}   a user says the notes are wrong */
  async sendFeedback(id: string, text: string): Promise<null> { if (!CONFIG.USE_MOCK) return http("POST", "/lectures/" + id + "/feedback", { text }); await wait(300); return null; },
  /* GET /courses/:id/review-pack -> {status:"none"|"processing"|"ready", hints[], sheet[], exam[]} */
  async getReviewPack(courseId: string): Promise<ReviewPack> {
    if (!CONFIG.USE_MOCK) return http("GET", "/courses/" + courseId + "/review-pack");
    await wait(900); const st = DATA.packs[courseId] || "none"; if (st !== "ready") return { status: st as "none" | "processing" };
    const hints: PackHint[] = [], sheet: PackTopic[] = [], exam: PackQuestion[] = [];
    DATA.lectures.filter(l => l.course === courseId && DATA.details[l.id]).forEach(l => { const d = DATA.details[l.id];
      d.alerts.forEach(a => hints.push({ ...a, lecture: l.title, lectureId: l.id }));
      d.sections.forEach(s => sheet.push({ topic: s.title, points: s.points.map(p => ({ text: p.text, off: !!p.off, t: p.t, lecture: l.title, lectureId: l.id })) }));
      d.quiz.forEach(q => exam.push({ ...q, lectureId: l.id })); });
    return { status: "ready", hints, sheet, exam };
  },
  /* Plans and paying (API-CHANGES.md 19). The numbers themselves come with GET /home as billing; after paying, Stripe sends
     the student back to #/plan (server/src/billing.ts PAID_RETURN). Everyone pays first: no card is kept, nothing is
     charged at the end of a month. */
  /* POST /checkout {planId: "term"} -> {url}   the semester pass, paid once on Stripe's page; url null: payments are not set up */
  async startCheckout(planId: string): Promise<PayReply> { if (!CONFIG.USE_MOCK) return http("POST", "/checkout", { planId });
    if (planId !== "term") return { url: null }; mockBill.plan = "term"; return { url: null, demo: true }; },
  /* POST /billing/payg {method: "balance"} -> {url: null}   pay as you go on, from the balance. The body is always sent: the server answers 400 to none */
  async startPayg(): Promise<PayReply> { if (!CONFIG.USE_MOCK) return http("POST", "/billing/payg", { method: "balance" }); await wait(200); mockBill.plan = "payg"; return { url: null, demo: true }; },
  /* DELETE /billing/payg   off; the balance stays for later */
  async stopPayg(): Promise<null> { if (!CONFIG.USE_MOCK) return http("DELETE", "/billing/payg"); await wait(200); if (mockBill.plan === "payg") mockBill.plan = "free"; return null; },
  /* POST /billing/topup {amount} -> {url}   whole currency units (plans.json payg.minTopUp to maxTopUp; the dialog offers
     billing.payg.topUpOptions). Opening the payment page also turns pay as you go on. */
  async topUp(amount: number): Promise<PayReply> { if (!CONFIG.USE_MOCK) return http("POST", "/billing/topup", { amount }); await wait(200);
    if (!Number.isInteger(amount) || amount < 20 || amount > 2000) throw mockErr(400, "Choose a whole amount from HK$20 to HK$2000.");
    mockBill.balance += amount; if (mockBill.plan === "free") mockBill.plan = "payg"; return { url: null, demo: true }; },
  /* POST /billing/promo {code} -> {billing}   4xx with a message when the code cannot be used */
  async applyPromo(code: string): Promise<{ billing: BillingView }> { if (!CONFIG.USE_MOCK) return http("POST", "/billing/promo", { code }); await wait(200);
    const c = code.replace(/\s+/g, "").toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(c)) throw mockErr(404, "That promo code is not valid. Check it and try again.");
    if (mockBill.promo) throw mockErr(409, "You have already used a promo code.");
    if (c === MOCK_REF) throw mockErr(400, "You cannot use your own code. Share it with a friend instead.");
    mockBill.promo = c; mockBill.bonus += CONFIG.PRICING.promoBonusHours * 3600; return { billing: mockBilling() }; },
  /* Sample build only: switch what the plan screens show (the plan page's "Sample data" box). */
  async demoPlan(x: DemoState): Promise<{ billing: BillingView }> { demoState(x); return { billing: mockBilling() }; },


  /* PATCH /lectures/:id {title?, course?} -- only the fields given are sent; a new course moves the lecture to another of the student's courses */
  async updateLecture(id: string, p: { title?: string; course?: string }): Promise<null> { if (!CONFIG.USE_MOCK) return http("PATCH", "/lectures/" + id, p); await wait(300);
    const l = DATA.lectures.find(x => x.id === id); if (!l) return null;
    if (p.title !== undefined) l.title = p.title;
    if (p.course !== undefined) { const c = DATA.courses.find(x => x.id === p.course); if (c) { l.course = p.course; DATA.upcoming.forEach(u => { if (u.lecture === id) u.course = c.code; }); } }
    return null; },
  /* DELETE /lectures/:id */
  async deleteLecture(id: string): Promise<null> { if (!CONFIG.USE_MOCK) return http("DELETE", "/lectures/" + id); DATA.lectures = DATA.lectures.filter(x => x.id !== id); return null; },
  /* PATCH /courses/:id {code, name} (added after the migration) */
  async updateCourse(id: string, code: string, name: string): Promise<null> { if (!CONFIG.USE_MOCK) return http("PATCH", "/courses/" + id, { code, name }); await wait(300);
    const c = DATA.courses.find(x => x.id === id); if (c) { const ids = new Set(DATA.lectures.filter(l => l.course === id).map(l => l.id)); DATA.upcoming.forEach(u => { if (u.lecture ? ids.has(u.lecture) : u.course === c.code) u.course = code; }); c.code = code; c.name = name; } return null; },
  /* DELETE /courses/:id -- the course and every lecture in it (added after the migration) */
  async deleteCourse(id: string): Promise<null> { if (!CONFIG.USE_MOCK) return http("DELETE", "/courses/" + id); await wait(300);
    const gone = new Set(DATA.lectures.filter(l => l.course === id).map(l => l.id)), code = DATA.courses.find(c => c.id === id)?.code; DATA.courses = DATA.courses.filter(c => c.id !== id); DATA.lectures = DATA.lectures.filter(l => !gone.has(l.id));
    DATA.upcoming = DATA.upcoming.filter(u => u.lecture ? !gone.has(u.lecture) : u.course !== code); gone.forEach(x => delete DATA.details[x]); delete DATA.packs[id]; return null; },
  /* GET /search?q= -> {results:[{lecture, text, t}]}  points in the notes of every lecture, at most 20 (added after the migration).
     Sample build: every word of the query has to be in the point, in any order. */
  async searchNotes(q: string): Promise<SearchReply> { if (!CONFIG.USE_MOCK) return http("GET", "/search?q=" + encodeURIComponent(q)); await wait(250);
    const words = q.toLowerCase().split(/\s+/).filter(Boolean), results: SearchReply["results"] = [];
    DATA.lectures.forEach(l => { const d = DATA.details[l.id]; if (d) d.sections.forEach(s => s.points.forEach(p => { const x = p.text.toLowerCase(); if (words.length && words.every(w => x.includes(w))) results.push({ lecture: l.id, text: p.text, t: p.t }); })); });
    return { results: results.slice(0, 20) }; },
  /* GET /search?find=1&q=[&course=] -> {results, lectures, more?}   Find in your notes (API-CHANGES.md 18): notes, topic
     titles and lines of the transcript, at most 6 places a lecture, 80 lectures. Sample build: the same search here (lib/find.ts). */
  async findInNotes(q: string, courseId?: string): Promise<SearchReply> { if (!CONFIG.USE_MOCK) return http("GET", "/search?find=1&q=" + encodeURIComponent(q) + (courseId ? "&course=" + encodeURIComponent(courseId) : "")); await wait(200);
    if (courseId && !DATA.courses.some(c => c.id === courseId)) throw new Error("This course does not exist.");
    return findLocal(DATA.lectures, DATA.details, q, courseId); },
  /* POST /courses/:id/review-pack -> {status} */
  async makeReviewPack(courseId: string): Promise<{ status: string }> { if (!CONFIG.USE_MOCK) return http("POST", "/courses/" + courseId + "/review-pack"); await wait(400); DATA.packs[courseId] = "ready"; return { status: "processing" }; },
  /* PUT /lectures/:id/progress {known:[cardIndex], quizScore} */
  async saveProgress(id: string, p: ProgressUpdate): Promise<null> { if (!CONFIG.USE_MOCK) return http("PUT", "/lectures/" + id + "/progress", p); return null; },
  /* POST /upcoming {course, date, kind, text} -> the date on the exam radar, with its id (added at the retest of 2026-11-23) */
  async addUpcoming(p: { course: string; date: string; kind: string; text: string }): Promise<Upcoming> { if (!CONFIG.USE_MOCK) return http("POST", "/upcoming", p); await wait(250);
    const c = DATA.courses.find(x => x.id === p.course); if (!c) throw new Error("That course does not exist.");
    const u = { date: p.date, kind: p.kind, text: p.text, course: c.code, lecture: null, t: null, id: "rd-" + Date.now().toString(36), day: "", mon: "" }; DATA.upcoming.push(u); return { ...u }; },
  /* DELETE /upcoming/:id -- only a date added by hand */
  async deleteUpcoming(id: string): Promise<null> { if (!CONFIG.USE_MOCK) return http("DELETE", "/upcoming/" + encodeURIComponent(id)); await wait(200); DATA.upcoming = DATA.upcoming.filter(u => u.id !== id); return null; },
  /* PUT /profile {school, major, yearOfStudy, gradYear, origin, consentMarketing, consentSurvey} -> {profile}   every field optional; the
     fields given are saved, the rest kept (API-CHANGES.md 14) */
  async updateProfile(p: ProfileUpdate): Promise<ProfileReply> { if (!CONFIG.USE_MOCK) return http("PUT", "/profile", p); await wait(300);
    const was = DATA.profile || { school: "", major: "", yearOfStudy: "", gradYear: null, origin: "", consentMarketing: false, consentSurvey: false, consentMarketingAt: null, consentSurveyAt: null }, at = new Date().toISOString();
    const mk = p.consentMarketing ?? was.consentMarketing, sv = p.consentSurvey ?? was.consentSurvey;
    DATA.profile = { school: p.school ?? was.school, major: p.major ?? was.major, yearOfStudy: p.yearOfStudy ?? was.yearOfStudy, gradYear: p.gradYear === undefined ? was.gradYear : p.gradYear ? Number(p.gradYear) : null,
      origin: p.origin ?? was.origin, consentMarketing: mk, consentSurvey: sv, consentMarketingAt: DATA.profile && mk === was.consentMarketing ? was.consentMarketingAt : at, consentSurveyAt: DATA.profile && sv === was.consentSurvey ? was.consentSurveyAt : at };
    return { profile: { ...DATA.profile } }; },
  /* POST /profile/later   "Skip for now", kept for the student's other devices */
  async profileLater(): Promise<null> { if (!CONFIG.USE_MOCK) return http("POST", "/profile/later"); await wait(200); return null; },
  /* PUT /settings {name, classLanguage, zhDefault, zhScript:"hant"|"hans"} */
  async updateSettings(p: SettingsUpdate): Promise<null> { if (!CONFIG.USE_MOCK) return http("PUT", "/settings", p); Object.assign(DATA.settings, { classLanguage: p.classLanguage, zhDefault: p.zhDefault, zhScript: p.zhScript }); await wait(300); return null; }
};
