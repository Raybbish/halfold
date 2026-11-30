/* ---------- store: everything the screens read ----------
   Module-level objects, as in sidenote.html. Code changes them and then calls bump() (lib/bus.ts) to redraw. */
import type { AskReply, BillingView, Course, Detail, Lecture, NoteHit, Point, ReviewCard, ReviewPack, SchoolGuess, Settings, SharedReply, Source, Upcoming, Usage, User, Week } from "../types";
import type { StoredChunk } from "../lib/idb";
import { CONFIG } from "../config";
import { PALETTE, mins, ymd } from "../lib/helpers";
import { LANG } from "../i18n";

export interface Orphan { id: string; code: string; sec: number; chunks: StoredChunk[] }
export interface Store {
  token: string | null; user: User | null; courses: Course[]; lectures: Lecture[]; upcoming: Upcoming[]; week: Week | null;
  settings: Settings; usage: Usage | null; today: string | null; detail: Record<string, Detail | null>; shared: Record<string, SharedReply>;
  pack: Record<string, ReviewPack>; orphan: Orphan | null; homeLoaded: boolean; error: string | null; next: string | null;
  /* The student's plan and recording time, from GET /home (INTEGRATION.md 3.6, API-CHANGES.md 19); null when the server
     sends none, and then no plan screen or line is shown (pages/Plan.tsx). */
  billing: BillingView | null;
  reviewCount: number | null;   // flashcards not marked as known, from GET /home; null when the server does not say
  /* The school the email address points to, from GET /home, to fill in the profile form (pages/Profile.tsx). The profile itself is user.profile. */
  schoolGuess: SchoolGuess | null;
  /* GET /home features: "notes2" turns on editing notes in place (features/notes/edit.ts, API-CHANGES.md 17). */
  features: string[];
}

export const S: Store = { token: null, user: null, courses: [], lectures: [], upcoming: [], week: null, settings: { classLanguage: "en", zhDefault: true }, usage: null, today: null, detail: {}, shared: {}, pack: {}, billing: null, orphan: null, homeLoaded: false, error: null, next: null, reviewCount: null, schoolGuess: null, features: [] };
/* Whether the server takes the calls of a feature it lists in GET /home features. */
export const can = (f: string) => S.features.includes(f);
export const course = (id: string | null | undefined) => S.courses.find(c => c.id === id);
export const lecture = (id: string) => S.lectures.find(l => l.id === id);
export const colorOf = (c: Course | undefined) => (c && c.color) || PALETTE[Math.max(0, S.courses.indexOf(c!)) % PALETTE.length];
/* "ECON 1001, week 9, Tue 10 Nov, 90 min". Passed to t() whole: the Chinese interface turns "week 9" and "90 min" into Chinese. */
export const meta = (l: Lecture, c: Course | undefined) => [c && c.code, l.week && "week " + l.week, l.date, l.duration && mins(l.duration)].filter(Boolean).join(", ");
export const today = () => S.today || ymd(new Date());   // the date where the student is, not the UTC date
export const daysLeft = (d: string) => Math.round((+new Date(d) - +new Date(today())) / 864e5);
export const dayMon = (d: string) => new Date(d).toLocaleDateString(LANG === "zh-Hant" ? "zh-HK" : LANG === "zh-Hans" ? "zh-CN" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const exHref = () => CONFIG.EXAMPLE_SHARE_ID ? "#/s/" + encodeURIComponent(CONFIG.EXAMPLE_SHARE_ID) : "";

/* The signed-in state lives in localStorage under sidenote.session as {token, user}. */
export const session = {
  load() { try { const s = JSON.parse(localStorage.getItem("sidenote.session") || "null"); if (s) { S.token = s.token; S.user = s.user; } } catch (e) {} },
  save() { try { localStorage.setItem("sidenote.session", JSON.stringify({ token: S.token, user: S.user })); } catch (e) {} },
  clear() { S.token = null; S.user = null; S.homeLoaded = false; S.detail = {}; S.pack = {}; S.billing = null; S.reviewCount = null; S.settings = { classLanguage: "en", zhDefault: true }; S.schoolGuess = null; S.features = []; try { localStorage.removeItem("sidenote.session"); localStorage.removeItem("sidenote.welcomed"); } catch (e) {} }
};

/* ---------- screen state ---------- */
export type Tab = "notes" | "slides" | "transcript" | "cards" | "quiz" | "ask";
/* The Ask tab: the question sent last, and its answer or why there is none. */
export interface AskState { q: string; busy?: boolean; res?: AskReply; err?: string }
export const state = { tab: "notes" as Tab, onlyOff: false, zh: false, pos: 0, hit: null as number | null, fc: 0, flip: false, known: new Set<number>(), qi: 0, picked: null as number | null, score: 0, done: false, q: "", tq: "", edit: false, order: null as number[] | null, wrong: [] as number[],
  found: null as Point | null, goFound: false, ask: null as AskState | null,
  /* Editing in place (features/notes/edit.ts): onlyKey shows only the starred notes; actP is the note whose tools are
     shown; focusP and focusKey are what gets the caret after the next draw (a new note, a summary line). */
  onlyKey: false, actP: null as Point | null, focusP: null as Point | null, focusKey: null as string | null,
  goto: null as string | null,   // the id of a place on the lecture page to bring into view once (a topic or a transcript line opened from Find)
  allLec: false,   // the home page lists every lecture, not only the latest eight ("Show all lectures"): this visit only
  closed: new Set<number>() };   // topics folded on the notes tab: this page visit only   // found: the point a search result opened, shown marked; goFound: scroll to it once

/* The Review page (#/review): the cards to go through, the one on screen, how many were marked as known on this pass.
   fresh: load the cards again on the next visit even when the route has not changed ("Go through the rest again"). */
export const rv = { cards: [] as ReviewCard[], i: 0, flip: false, known: 0, total: 0, fresh: false };

/* The current route, #/a/b. route() updates it in place. */
export const R = { a: "", b: "" };

/* The lecture on screen (lecture page or shared page). Set while the page is drawn, read by the actions and the player. */
export interface Cur { l: Lecture; c: Course | undefined; d: Detail | null | undefined; shared: boolean }
export let cur: Cur | null = null;
export function setCur(c: Cur) { cur = c; }

/* A timestamp link elsewhere (exam radar, review pack) opens the lecture with the recording at that second. */
export let pendingPos = 0;
export function setPendingPos(t: number) { pendingPos = t; }
/* A search result on the home page opens the lecture at that point of the notes (added after the migration). */
export let pendingPoint: NoteHit | null = null;
export function setPendingPoint(h: NoteHit | null) { pendingPoint = h; }
/* A result of Find in your notes that is not a note: a topic (sec) or a line of the transcript (said, its time), or the
   lecture's own transcript search (tq, "more in this lecture"). Applied once, when that lecture opens (router.ts). */
export let pendingPlace: { sec?: number; said?: number; tq?: string } | null = null;
export function setPendingPlace(p: typeof pendingPlace) { pendingPlace = p; }
/* The point a search result means: the same id, the same place with the same text, the same text, or else the same timestamp. */
export const findPoint = (d: Detail, h: NoteHit): Point | null => { const all = d.sections.flatMap(s => s.points);
  const at = h.section != null && h.index != null && d.sections[h.section] ? d.sections[h.section].points[h.index] : undefined;
  return (h.id ? all.find(p => p.id === h.id) : undefined) || (at && at.text === h.text ? at : undefined) || all.find(p => p.text === h.text) || (h.t != null ? all.find(p => p.t === h.t) : undefined) || null; };

/* What #app shows while route() is loading. "blank" until the first route; null = the page itself. */
export const view = { loader: "blank" as "blank" | "shell" | "center" | null };

/* Sign-in form. A redraw used to clear the inputs, so what was typed is kept here (React keeps it now as well). */
export const auth = { err: "", busy: false, code: "", name: "",
  /* SIGN_IN "email": the address and the code typed, which step is shown, whether the server asked for an invite code
     (invite: it answered 403) and what it said when the address is new to Halfold (need, shown as a note, not as an error).
     Kept as they are typed: every redraw draws the form anew. */
  email: "", otp: "", step: "email" as "email" | "code", invite: false, need: "",
  /* A code from a classmate's link (#/r/CODE): kept in the invite code field, which then shows on the email sign-in's
     second step too, and is sent with the first try (a new address signs up with it; a known one ignores it). */
  link: "" };

/* New lecture form. */
export const nf = { mode: "record" as Source, courseId: null as string | null, title: "", lang: null as string | null, file: null as File | null, slides: null as File | null, link: "", err: "", busy: false };
/* The language spoken in class. Taught in English, Mandarin or Cantonese, or a mix with English (retest of 2026-11-23: the
   options were all "English with ...", as if only English-taught classes in Hong Kong used Halfold). The mixed ones are
   named as in the Studio design ("English mixed with ..."), after Cantonese; their values are the server's. */
export const LANGS = [["en", "English"], ["zh", "Mandarin"], ["yue", "Cantonese"], ["en-zh", "English mixed with Mandarin"], ["en-yue", "English mixed with Cantonese"], ["auto", "Detect automatically"]] as const;
