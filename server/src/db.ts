/* The database: SQLite through node:sqlite (built into Node, no native build). Everything the routes and the
   pipeline store goes through Store, so another database means rewriting this file only. */
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import type { Alert, Detail, Line, LectureStatus, Mark, MarkKind, ReviewCard, Source } from "../../src/types";
import type { ClassLanguage } from "./config";
import type { Covered } from "./meter";
import { mixQuiz } from "./notes/mix";
import { slideLabels } from "./notes/normalize";
import { giveIds, publicPoint } from "./notes/edits";
import type { FindLecture } from "./find";

/* email: the address the student signs in with (phase 4), bound the first time with the invite code; null for an
   invite code nobody has used with an email yet. stripe_customer: the student in Stripe while plans were monthly
   subscriptions (before 2026-11-24); no longer used. */
export interface UserRow {
  id: string; invite_code: string; name: string; class_language: string; zh_default: number; zh_script: string | null;
  email: string | null; stripe_customer: string | null;
  signed_up_at: string | null;   // when the email was bound to the account: a sign-up; null for accounts from before 2026-11-24
}
/* The profile and consents asked for after the first sign-in (profile.ts). Fields "" or null: not given (origin "" is also
   "Prefer not to say"). consent_*: 1 given, 0 not, null never answered; consent_*_at: when that choice was made.
   saved_at: when the profile was first saved (the student is not asked again); skipped_at: when "Skip for now" was chosen. */
export interface ProfileRow {
  user_id: string; school: string | null; major: string | null; year_of_study: string | null; grad_year: number | null; origin: string | null;
  consent_marketing: number | null; consent_marketing_at: string | null; consent_survey: number | null; consent_survey_at: string | null;
  saved_at: string | null; skipped_at: string | null; updated_at: string;
}
/* Every consent answer and change, kept: given 1 or 0; wording: which text was shown (profile.ts CONSENT_WORDING);
   source: first (the first time the profile was saved) or change (a later save, in Settings or on the form again). */
export interface ConsentRow { id: number; user_id: string; kind: "marketing" | "survey"; given: number; wording: string; source: string; created_at: string }
export type ProfileFields = Partial<Pick<ProfileRow, "school" | "major" | "year_of_study" | "grad_year" | "origin">>;
export interface LoginCodeRow { email: string; code_hash: string; expires_at: string; tries: number; created_at: string }
/* A Stripe Checkout the student was sent to. kind: what it buys ("term", "topup") and amount: its price in cents, fixed
   when the Checkout is made, so a price changed in plans.json since does not change it. Checkouts from before
   2026-11-29 have neither: card, plan and days say which pass they bought. status open, complete, expired or failed.
   payment_intent: the payment, once complete (a refund names it). returned: the share of the payment given back so far
   (refunds, a dispute lost), 0 to 1. */
export interface CheckoutRow {
  id: string; user_id: string; card: string; mode: string; status: string; created_at: string; done_at: string | null;
  plan: string | null; days: number | null; payment_intent: string | null; returned: number; kind: string | null; amount: number | null;
}
export interface UsageRow {
  lecture_id: string; user_id: string; course_id: string; media_at: string; week: string; month: string;
  seconds: number; free_seconds: number; bonus_seconds: number; debt_seconds: number; paid_seconds: number;
  covered: Covered; amount_cents: number; updated_at: string;
}
export interface BillingStateRow {
  user_id: string; payg_on: number; payg_since: string | null; payg_off_at: string | null;
  term_until: string | null; term_checkout: string | null; promo_used: string | null; referral_code: string | null;
  referred_by: string | null; referral_rewarded: number;
}
export interface CourseRow { id: string; user_id: string; code: string; name: string; color: string | null; created_at: string }
export interface LectureRow {
  id: string; user_id: string; course_id: string; title: string; language: ClassLanguage; source: Source; status: LectureStatus;
  duration: number | null; client_duration: number | null; recording_file: string | null; has_slides: number; error: string | null;
  created_at: string; finished_at: string | null;
  /* Live recordings (phase 2). live_from: where the next live transcription round starts, in seconds. live_audio: seconds
     of audio received so far. live_limit: 0; 1 = warned that the student's recording time is nearly used (billing.ts
     liveLeft); 2 = no more audio taken (the recording reached MAX_UPLOAD_MB); 3 = told the time is used up, audio still taken.
     chunk_bytes: bytes of audio received. audio_expired: the recording was deleted after AUDIO_KEEP_DAYS. */
  live_from: number; live_audio: number; live_limit: number; chunk_bytes: number; audio_expired: number;
  live_held: string | null;   // JSON words of a sentence not finished at the end of the last round (live/windows.ts holdUnfinished)
  live_gaps: string | null;   // JSON [from, to] stretches a live round skipped after an outage, transcribed when the recording ends
  /* Phase 3. share_id: the id in the shared link (#/s/:id), null when not shared; share_url: that link as the student
     copied it. refile: 1 while slides sent after the notes are being matched to the points. copied_from: the lecture a
     shared copy was saved from (POST /shared/:id/save). */
  share_id: string | null; share_url: string | null; refile: number; copied_from: string | null;
  /* Video links. link: what the student pasted (source "link"). public_error: why the lecture failed, in a sentence for
     the student, when that is known (a download that failed); error keeps the details for the log. */
  link: string | null; public_error: string | null;
  media_at?: string | null;   // when the media was made; decides which week the lecture counts in
  /* auto_title: 1 while the title is the dated one the front end filled in (createLecture autoTitle) and nobody renamed
     the lecture; the notes then give it the title the model wrote (saveNotes). */
  auto_title: number;
  /* The same class recorded by several students (dedupe.ts). content_key: what the recording is, "file:<sha256>" for an
     upload or "youtube:<id>" for a link, null when it is never matched; reused_from: the lecture whose transcript this
     one copied instead of transcribing (null when it was transcribed for this lecture). */
  content_key: string | null; reused_from: string | null;
}
/* A dated alert of the notes (the upcoming table). */
export interface Dated { date: string; kind: string; text: string; t: number }
/* The notes as the model wrote them, kept next to the notes the student edits, so that the next student with the same
   recording gets these and not this student's edits (dedupe.ts). zh: whether they have Chinese explanations (both
   scripts since the retest of 2026-11-23); notes kept before that hold the one script's name ("hans", "hant", or null),
   so they no longer match and are written anew. */
export interface OriginalNotes { detail: Detail; dated: Dated[]; title: string | null; zh: boolean | string | null }
/* class_recordings: one row per lecture whose notes were written, kept after the lecture is deleted (npm run costs).
   class_id: the lecture that was transcribed for this class (the lecture itself when nothing was reused); match_on:
   "file", "link" or null (a live recording, or a link that is never matched); reused: what was copied. */
export interface ClassRecordingRow {
  lecture_id: string; user_id: string; class_id: string; match_on: string | null; reused: "none" | "transcript" | "notes"; created_at: string;
}
/* A date on the exam radar: one the lecturer said (lecture_id, t), or one the student added by hand (id; lecture_id and t null). */
export interface UpcomingRow { lecture_id: string | null; date: string; kind: string; text: string; t: number | null; course_code: string; id: string | null }
export interface PackRow { course_id: string; status: "processing" | "ready" | "failed"; lecture_ids: string; pack_json: string | null; error: string | null; updated_at: string }
export interface FeedbackRow { id: number; lecture_id: string; user_id: string; text: string; created_at: string; title: string; course_code: string; user_name: string }
/* stage "slides": matching slides sent later to the notes; "pack": a review pack, logged with the course id in lecture_id;
   "slides-pack": a study pack written from the slide deck alone (notes/slidesPack.ts).
   "ask": a question about one lecture (POST /lectures/:id/ask); "explain": a point's Chinese explanation written again
   after the student changed its text (editing.ts). */
export interface CostEntry {
  lectureId: string; userId: string | null; stage: "stt" | "notes" | "live" | "catchup" | "slides" | "pack" | "slides-pack" | "ask" | "explain"; provider: string; model: string;
  audioSeconds?: number | null; inputTokens?: number | null; cachedInputTokens?: number | null; outputTokens?: number | null;
  reasoningTokens?: number | null; usd: number | null; meta?: Record<string, unknown>;
}
export interface CostRow {
  id: number; lecture_id: string; user_id: string | null; stage: string; provider: string; model: string; audio_seconds: number | null;
  input_tokens: number | null; cached_input_tokens: number | null; output_tokens: number | null; reasoning_tokens: number | null;
  usd: number | null; meta_json: string | null; created_at: string;
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, invite_code TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '',
  class_language TEXT NOT NULL DEFAULT 'en', zh_default INTEGER NOT NULL DEFAULT 0, zh_script TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS courses (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, code TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
  color TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lectures (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL, language TEXT NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL, duration REAL, client_duration REAL,
  recording_file TEXT, has_slides INTEGER NOT NULL DEFAULT 0, error TEXT, created_at TEXT NOT NULL, finished_at TEXT);
CREATE INDEX IF NOT EXISTS lectures_user ON lectures(user_id, created_at);
CREATE TABLE IF NOT EXISTS transcripts (
  lecture_id TEXT PRIMARY KEY REFERENCES lectures(id) ON DELETE CASCADE, provider TEXT NOT NULL, model TEXT NOT NULL,
  lines_json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS details (
  lecture_id TEXT PRIMARY KEY REFERENCES lectures(id) ON DELETE CASCADE, detail_json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS upcoming (
  lecture_id TEXT NOT NULL REFERENCES lectures(id) ON DELETE CASCADE, date TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, t REAL NOT NULL);
CREATE TABLE IF NOT EXISTS chunks (
  lecture_id TEXT NOT NULL REFERENCES lectures(id) ON DELETE CASCADE, seq INTEGER NOT NULL, bytes INTEGER NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (lecture_id, seq));
CREATE TABLE IF NOT EXISTS live_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lecture_id TEXT NOT NULL REFERENCES lectures(id) ON DELETE CASCADE, t REAL NOT NULL, text TEXT NOT NULL, sent_seq INTEGER);
CREATE INDEX IF NOT EXISTS live_lines_lecture ON live_lines(lecture_id, t);
CREATE TABLE IF NOT EXISTS live_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lecture_id TEXT NOT NULL REFERENCES lectures(id) ON DELETE CASCADE, t REAL NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, sent_seq INTEGER);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS progress (
  lecture_id TEXT PRIMARY KEY REFERENCES lectures(id) ON DELETE CASCADE, known_json TEXT NOT NULL, quiz_score REAL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lecture_id TEXT NOT NULL REFERENCES lectures(id) ON DELETE CASCADE, user_id TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS packs (
  course_id TEXT PRIMARY KEY REFERENCES courses(id) ON DELETE CASCADE, status TEXT NOT NULL, lecture_ids TEXT NOT NULL DEFAULT '',
  pack_json TEXT, error TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS login_codes (
  email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS code_sends (email TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS code_sends_at ON code_sends(created_at);
/* passes and quota: the plans of before 2026-11-29 (monthly limits, passes). Kept in old databases and no longer written;
   only passes.until is read, the day an old pass holder's recordings are kept from (oldPassUntil, audio.ts keptUntil). */
CREATE TABLE IF NOT EXISTS passes (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, plan TEXT NOT NULL, until TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkouts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, card TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL,
  created_at TEXT NOT NULL, done_at TEXT);
CREATE TABLE IF NOT EXISTS quota (
  kind TEXT NOT NULL, ref TEXT NOT NULL, user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (kind, ref));
CREATE INDEX IF NOT EXISTS quota_user ON quota(user_id, kind, created_at);
CREATE TABLE IF NOT EXISTS marks (
  lecture_id TEXT NOT NULL REFERENCES lectures(id) ON DELETE CASCADE, t REAL NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (lecture_id, t, kind));
/* Words the student typed while recording (marks of kind "note", API-CHANGES.md 17). The same words at the same moment are kept once. */
CREATE TABLE IF NOT EXISTS class_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lecture_id TEXT NOT NULL REFERENCES lectures(id) ON DELETE CASCADE, t REAL NOT NULL, text TEXT NOT NULL,
  created_at TEXT NOT NULL, UNIQUE (lecture_id, t, text));
CREATE TABLE IF NOT EXISTS remote_files (
  lecture_id TEXT NOT NULL REFERENCES lectures(id) ON DELETE CASCADE, name TEXT NOT NULL, bytes INTEGER NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (lecture_id, name));
CREATE TABLE IF NOT EXISTS remote_deletes (key TEXT PRIMARY KEY, tries INTEGER NOT NULL DEFAULT 0, error TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS radar_dates (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  date TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS radar_dates_user ON radar_dates(user_id, date);
CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, school TEXT, major TEXT, year_of_study TEXT, grad_year INTEGER, origin TEXT,
  consent_marketing INTEGER, consent_marketing_at TEXT, consent_survey INTEGER, consent_survey_at TEXT, saved_at TEXT, skipped_at TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, given INTEGER NOT NULL,
  wording TEXT NOT NULL, source TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS consents_user ON consents(user_id, kind, id);
CREATE TABLE IF NOT EXISTS costs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lecture_id TEXT NOT NULL, user_id TEXT, stage TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL,
  audio_seconds REAL, input_tokens INTEGER, cached_input_tokens INTEGER, output_tokens INTEGER, reasoning_tokens INTEGER, usd REAL,
  meta_json TEXT, created_at TEXT NOT NULL);
/* Billing ledger. usage has no foreign key on purpose: what a lecture used is kept after the lecture is deleted. */
CREATE TABLE IF NOT EXISTS usage (
  lecture_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, course_id TEXT NOT NULL, media_at TEXT NOT NULL, week TEXT NOT NULL, month TEXT NOT NULL,
  seconds REAL NOT NULL, free_seconds REAL NOT NULL, bonus_seconds REAL NOT NULL, debt_seconds REAL NOT NULL, paid_seconds REAL NOT NULL,
  covered TEXT NOT NULL, amount_cents INTEGER NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS usage_week ON usage(user_id, week);
CREATE INDEX IF NOT EXISTS usage_month ON usage(user_id, month);
CREATE TABLE IF NOT EXISTS money (
  id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, at TEXT NOT NULL, kind TEXT NOT NULL, cents INTEGER NOT NULL, ref TEXT, note TEXT);
CREATE INDEX IF NOT EXISTS money_user ON money(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS money_lecture ON money(ref) WHERE kind = 'lecture';
CREATE TABLE IF NOT EXISTS bonus (
  user_id TEXT NOT NULL, seconds INTEGER NOT NULL, source TEXT NOT NULL, at TEXT NOT NULL, UNIQUE (user_id, source));
CREATE TABLE IF NOT EXISTS billing_state (
  user_id TEXT PRIMARY KEY, payg_on INTEGER NOT NULL DEFAULT 0, payg_since TEXT, payg_off_at TEXT, term_until TEXT, term_checkout TEXT,
  promo_used TEXT, referral_code TEXT UNIQUE, referred_by TEXT, referral_rewarded INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS promo_codes (
  code TEXT PRIMARY KEY, seconds INTEGER NOT NULL, until TEXT, max_uses INTEGER, uses INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS class_readers (
  course_id TEXT NOT NULL, reader_id TEXT NOT NULL, semester TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (course_id, reader_id, semester));
CREATE TABLE IF NOT EXISTS class_recordings (
  lecture_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, class_id TEXT NOT NULL, match_on TEXT, reused TEXT NOT NULL, created_at TEXT NOT NULL);
`;

const now = () => new Date().toISOString();
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const ALPHA = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
/* Ids use letters and digits only (INTEGRATION.md section 1: ids are letters, digits, _ and -). */
export function randomId(len: number) { const b = randomBytes(len); let s = ""; for (let i = 0; i < len; i++) s += ALPHA[b[i] % ALPHA.length]; return s; }
const normCode = (code: string) => code.trim().toLowerCase();

/* Columns added after phase 1, added in place to an existing database. */
const ADDED: [string, string, string][] = [
  ["lectures", "live_from", "REAL NOT NULL DEFAULT 0"], ["lectures", "live_audio", "REAL NOT NULL DEFAULT 0"],
  ["lectures", "live_limit", "INTEGER NOT NULL DEFAULT 0"], ["lectures", "chunk_bytes", "INTEGER NOT NULL DEFAULT 0"],
  ["lectures", "audio_expired", "INTEGER NOT NULL DEFAULT 0"], ["lectures", "live_held", "TEXT"], ["lectures", "live_gaps", "TEXT"],
  ["lectures", "share_id", "TEXT"], ["lectures", "share_url", "TEXT"], ["lectures", "refile", "INTEGER NOT NULL DEFAULT 0"], ["lectures", "copied_from", "TEXT"],
  ["lectures", "link", "TEXT"], ["lectures", "public_error", "TEXT"], ["lectures", "auto_title", "INTEGER NOT NULL DEFAULT 0"],
  ["lectures", "content_key", "TEXT"], ["lectures", "reused_from", "TEXT"], ["details", "original_json", "TEXT"],
  ["users", "email", "TEXT"], ["users", "stripe_customer", "TEXT"], ["sessions", "last_used", "TEXT"], ["users", "signed_up_at", "TEXT"],
  ["profiles", "saved_at", "TEXT"], ["profiles", "skipped_at", "TEXT"],   // a database made with the first version of PR 22 (never deployed)
  /* One-time payments and refunds (2026-11-24). */
  ["passes", "card", "TEXT"], ["checkouts", "plan", "TEXT"], ["checkouts", "days", "INTEGER"], ["checkouts", "payment_intent", "TEXT"],
  ["checkouts", "returned", "REAL NOT NULL DEFAULT 0"],
  /* Billing by weekly free time and prepaid hours. media_at: when the lecture's media was made (decides its week). */
  ["lectures", "media_at", "TEXT"], ["checkouts", "kind", "TEXT"], ["checkouts", "amount", "INTEGER"]
];

/* gap: the stretch [from, to] this round skipped to catch up after an outage (live/transcriber.ts CATCH_UP_WINDOW). */
export interface LiveRound { from: number; next: number; audioEnd: number; lines: Line[]; alerts: Alert[]; held: unknown[]; gap?: [number, number] }

/* The stretches live rounds skipped (lectures.live_gaps). */
export function liveGaps(json: string | null): [number, number][] {
  if (!json) return [];
  try {
    const g = JSON.parse(json);
    return Array.isArray(g) ? g.filter((x): x is [number, number] => Array.isArray(x) && x.length === 2 && x.every(Number.isFinite)) : [];
  } catch { return []; }
}

export class Store {
  readonly db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file); this.db.exec(SCHEMA);
    for (const [table, col, type] of ADDED) {
      const have = (this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some(c => c.name === col);
      if (!have) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
    }
    this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS lectures_share ON lectures(share_id)");
    this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email)");
    /* 中文解釋 is shown by default (retest of 2026-11-23: a core feature, on unless the student turns it off). Students
       who were made before had it off only because that was the default then: turned on once, then theirs to change. */
    this.tx(() => {
      if (this.db.prepare("SELECT 1 FROM meta WHERE key = 'zh_default_on'").get()) return;
      this.db.exec("UPDATE users SET zh_default = 1");
      this.db.prepare("INSERT INTO meta (key, value) VALUES ('zh_default_on', ?)").run(now());
    });
    this.db.exec("CREATE INDEX IF NOT EXISTS lectures_content ON lectures(content_key) WHERE content_key IS NOT NULL");
    this.db.exec("CREATE INDEX IF NOT EXISTS checkouts_payment ON checkouts(payment_intent)");
  }
  close() { this.db.close(); }

  /* ---- Billing ledger ---- */
  usage(lectureId: string) { return this.db.prepare("SELECT * FROM usage WHERE lecture_id = ?").get(lectureId) as UsageRow | undefined; }
  /* One row per lecture; the charge in money is rewritten with it so the balance always follows what usage says. */
  putUsage(u: UsageRow) {
    this.tx(() => {
      this.db.prepare(`INSERT OR REPLACE INTO usage (lecture_id, user_id, course_id, media_at, week, month, seconds, free_seconds, bonus_seconds, debt_seconds, paid_seconds, covered, amount_cents, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(u.lecture_id, u.user_id, u.course_id, u.media_at, u.week, u.month, u.seconds, u.free_seconds, u.bonus_seconds, u.debt_seconds, u.paid_seconds, u.covered, u.amount_cents, u.updated_at);
      this.db.prepare("DELETE FROM money WHERE kind = 'lecture' AND ref = ?").run(u.lecture_id);
      if (u.amount_cents !== 0) this.db.prepare("INSERT INTO money (user_id, at, kind, cents, ref) VALUES (?, ?, 'lecture', ?, ?)").run(u.user_id, now(), -u.amount_cents, u.lecture_id);
    });
  }
  dropUsage(lectureId: string) {
    this.tx(() => {
      this.db.prepare("DELETE FROM usage WHERE lecture_id = ?").run(lectureId);
      this.db.prepare("DELETE FROM money WHERE kind = 'lecture' AND ref = ?").run(lectureId);
    });
  }
  /* ---- Classmates who read shared notes (billing classFree) ---- */
  /* A reader counts once per course and semester (semester: that semester's last day, plans.json term.ends): a classmate who
     comes back next semester counts again then. The first visit of the semester stays. */
  /* False when this reader was counted already this semester. */
  addReader(courseId: string, readerId: string, semester: string, at = now()) {
    return Number(this.db.prepare("INSERT OR IGNORE INTO class_readers (course_id, reader_id, semester, at) VALUES (?, ?, ?, ?)").run(courseId, readerId, semester, at).changes) > 0;
  }
  /* How many readers of the course came in that semester, before untilIso (null: no limit). */
  readers(courseId: string, semester: string, untilIso: string | null = null) {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM class_readers WHERE course_id = ? AND semester = ? AND at < ?")
      .get(courseId, semester, untilIso ?? "\uffff") as { n: number }).n;
  }
  /* The courses of the student that have a lecture shared now. */
  sharedCourses(userId: string) {
    return this.db.prepare("SELECT * FROM courses WHERE user_id = ? AND id IN (SELECT course_id FROM lectures WHERE share_id IS NOT NULL) ORDER BY created_at")
      .all(userId) as unknown as CourseRow[];
  }
  usageInWeek(userId: string, week: string) { return this.db.prepare("SELECT * FROM usage WHERE user_id = ? AND week = ? ORDER BY media_at").all(userId, week) as unknown as UsageRow[]; }
  usageInMonth(userId: string, month: string) { return this.db.prepare("SELECT * FROM usage WHERE user_id = ? AND month = ? ORDER BY media_at").all(userId, month) as unknown as UsageRow[]; }
  debtsBefore(userId: string, week: string) {
    return this.db.prepare("SELECT week, SUM(debt_seconds) AS seconds FROM usage WHERE user_id = ? AND week < ? GROUP BY week HAVING SUM(debt_seconds) > 0 ORDER BY week").all(userId, week).map(r => ({ week: String(r.week), seconds: Number(r.seconds) }));
  }
  addMoney(m: { user_id: string; kind: "topup" | "refund" | "adjust"; cents: number; ref: string | null; note?: string }) {
    this.db.prepare("INSERT INTO money (user_id, at, kind, cents, ref, note) VALUES (?, ?, ?, ?, ?, ?)").run(m.user_id, now(), m.kind, m.cents, m.ref, m.note ?? null);
  }
  balanceCents(userId: string) { return Number((this.db.prepare("SELECT COALESCE(SUM(cents), 0) AS n FROM money WHERE user_id = ?").get(userId) as { n: number }).n); }
  /* False when this source already gave the user time (a promo code, a referral), so it cannot be counted twice. */
  addBonus(userId: string, seconds: number, source: string) {
    return Number(this.db.prepare("INSERT OR IGNORE INTO bonus (user_id, seconds, source, at) VALUES (?, ?, ?, ?)").run(userId, seconds, source, now()).changes) > 0;
  }
  bonusTotal(userId: string) { return Number((this.db.prepare("SELECT COALESCE(SUM(seconds), 0) AS n FROM bonus WHERE user_id = ?").get(userId) as { n: number }).n); }
  billingState(userId: string): BillingStateRow {
    const r = this.db.prepare("SELECT * FROM billing_state WHERE user_id = ?").get(userId) as BillingStateRow | undefined;
    return r ?? { user_id: userId, payg_on: 0, payg_since: null, payg_off_at: null, term_until: null, term_checkout: null, promo_used: null, referral_code: null, referred_by: null, referral_rewarded: 0 };
  }
  /* People who used this student's referral code, and how many of them have paid (a completed top up or semester pass). */
  referredCount(userId: string) { return Number((this.db.prepare("SELECT COUNT(*) AS n FROM billing_state WHERE referred_by = ?").get(userId) as { n: number }).n); }
  referredPaid(userId: string) {
    return Number((this.db.prepare(`SELECT COUNT(DISTINCT c.user_id) AS n FROM checkouts c JOIN billing_state b ON b.user_id = c.user_id
      WHERE b.referred_by = ? AND c.status = 'complete' AND c.kind IN ('topup', 'term')`).get(userId) as { n: number }).n);
  }
  /* Only the fields given change; one given as undefined is left as it is (not set to NULL). */
  setBillingState(userId: string, p: Partial<Omit<BillingStateRow, "user_id">>) {
    const keys = (Object.keys(p) as (keyof typeof p)[]).filter(k => p[k] !== undefined);
    if (!keys.length) return;
    const cols = keys.join(", "), marks = keys.map(() => "?").join(", "), set = keys.map(k => `${k} = excluded.${k}`).join(", ");
    this.db.prepare(`INSERT INTO billing_state (user_id, ${cols}) VALUES (?, ${marks}) ON CONFLICT(user_id) DO UPDATE SET ${set}`).run(userId, ...keys.map(k => p[k] ?? null));
  }
  /* Lectures being recorded or made that usage does not count yet (shown as "in progress"); a copy or a slides-only lecture is never counted. */
  inProgress(userId: string) {
    return this.db.prepare(`SELECT * FROM lectures WHERE user_id = ? AND status IN ('recording', 'processing') AND copied_from IS NULL
      AND (source <> 'slides' OR recording_file IS NOT NULL) AND id NOT IN (SELECT lecture_id FROM usage) ORDER BY created_at`).all(userId) as unknown as LectureRow[];
  }
  setMediaAt(id: string, at = now()) { this.db.prepare("UPDATE lectures SET media_at = ? WHERE id = ?").run(at, id); }
  /* The length of an upload's file, read when it arrived: what it counts for until the pipeline reads it again (billing.ts
     soFar). The length the browser gives at finish replaces it (startProcessing). */
  setClientDuration(id: string, seconds: number | null) { this.db.prepare("UPDATE lectures SET client_duration = ? WHERE id = ?").run(seconds, id); }
  /* Promo time used so far, by every lecture of the student but one (the one being counted). */
  bonusUsed(userId: string, exceptLecture = "") {
    return Number((this.db.prepare("SELECT COALESCE(SUM(bonus_seconds), 0) AS n FROM usage WHERE user_id = ? AND lecture_id <> ?").get(userId, exceptLecture) as { n: number }).n);
  }
  /* What the student's lectures used since a time (npm run plan -- show). */
  usageSince(userId: string, sinceIso: string) { return this.db.prepare("SELECT * FROM usage WHERE user_id = ? AND media_at >= ? ORDER BY media_at").all(userId, sinceIso) as unknown as UsageRow[]; }
  /* fn's reads and writes as one transaction (Billing: the ledger read and the lecture's row written from what it read;
     a refund's share and the money it takes back). fn is synchronous: it must not await. The Store's own transactions
     inside it (putUsage, closeCheckout) join it. SQLite has no nested BEGIN, so an inner one is a savepoint: it undoes
     only its own part when it fails and the failure is caught, and nothing is kept unless the outermost one commits. */
  atomic<T>(fn: () => T): T { return this.tx(fn); }
  private depth = 0;
  private tx<T>(fn: () => T): T {
    const sp = this.depth ? `tx${this.depth}` : "";
    this.db.exec(sp ? `SAVEPOINT ${sp}` : "BEGIN");
    this.depth++;
    try { const r = fn(); this.db.exec(sp ? `RELEASE ${sp}` : "COMMIT"); return r; }
    catch (e) { this.db.exec(sp ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : "ROLLBACK"); throw e; }
    finally { this.depth--; }
  }

  /* The key that signs playback links, made once and kept, so links still work after a restart. */
  secret() {
    const r = this.db.prepare("SELECT value FROM meta WHERE key = 'link_secret'").get() as { value: string } | undefined;
    if (r) return r.value;
    this.db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('link_secret', ?)").run(randomBytes(32).toString("base64url"));
    return (this.db.prepare("SELECT value FROM meta WHERE key = 'link_secret'").get() as { value: string }).value;
  }

  /* When plans began on this server (the first start of phase 4). Recordings made before it are kept as if made that day,
     so turning plans on does not delete old recordings at once. */
  private since: string | null = null;
  plansSince() {
    if (this.since) return this.since;
    this.db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('plans_since', ?)").run(now());
    return this.since = (this.db.prepare("SELECT value FROM meta WHERE key = 'plans_since'").get() as { value: string }).value;
  }

  /* ---- users and sessions ---- */
  addInviteCode(code: string, name = ""): UserRow {
    const c = normCode(code); if (!c) throw new Error("empty invite code");
    this.db.prepare("INSERT OR IGNORE INTO users (id, invite_code, name, zh_default, created_at) VALUES (?, ?, ?, 1, ?)").run("u" + randomId(12), c, name, now());
    return this.userByCode(c)!;
  }
  /* An account made from a promo code at sign-in: it has no invite code of its own, so it gets a random internal one
     (invite_code is required and unique), and the email is bound from the start. */
  createEmailUser(email: string, name: string): UserRow {
    const id = "u" + randomId(12), at = now();
    this.db.prepare("INSERT INTO users (id, invite_code, name, zh_default, created_at, email, signed_up_at) VALUES (?, ?, ?, 1, ?, ?, ?)").run(id, "promo-" + randomId(10), name, at, email, at);
    return this.user(id)!;
  }
  userByCode(code: string) { return this.db.prepare("SELECT * FROM users WHERE invite_code = ?").get(normCode(code)) as UserRow | undefined; }
  listUsers() { return this.db.prepare("SELECT * FROM users ORDER BY created_at").all() as unknown as UserRow[]; }
  user(id: string) { return this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined; }
  setUserName(id: string, name: string) { this.db.prepare("UPDATE users SET name = ? WHERE id = ?").run(name, id); }
  createSession(userId: string) {
    const token = randomBytes(32).toString("base64url"), at = now();
    this.db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, last_used) VALUES (?, ?, ?, ?)").run(hashToken(token), userId, at, at);
    return token;
  }
  /* The student a token belongs to. A sign-in not used for maxIdleDays has ended (and is removed); one in use is marked
     as used at most once an hour, so a request does not always write. */
  userByToken(token: string, maxIdleDays = Infinity, at = new Date()) {
    const h = hashToken(token);
    const row = this.db.prepare("SELECT users.*, COALESCE(sessions.last_used, sessions.created_at) AS session_used FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ?")
      .get(h) as (UserRow & { session_used: string }) | undefined;
    if (!row) return undefined;
    const idle = at.getTime() - Date.parse(row.session_used);
    if (idle > maxIdleDays * 86400_000) { this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(h); return undefined; }
    if (idle > 3600_000) this.db.prepare("UPDATE sessions SET last_used = ? WHERE token_hash = ?").run(at.toISOString(), h);
    const { session_used: _s, ...user } = row;
    return user as UserRow;
  }
  endSession(token: string) { this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token)); }
  userByEmail(email: string) { return this.db.prepare("SELECT * FROM users WHERE email = ?").get(email) as UserRow | undefined; }
  /* Binds an address to an invite code's account; false when the account already has one or the address is taken. This
     is the student's sign-up: its time is kept (daily sign-ups, scripts/signups.ts; the profile asked for, profile.ts). */
  bindEmail(userId: string, email: string) {
    try { return Number(this.db.prepare("UPDATE users SET email = ?, signed_up_at = ? WHERE id = ? AND email IS NULL").run(email, now(), userId).changes) > 0; }
    catch (e) { if (/UNIQUE/i.test((e as Error).message)) return false; throw e; }
  }
  setSettings(id: string, s: { name: string; classLanguage: string; zhDefault: boolean; zhScript?: string }) {
    this.db.prepare("UPDATE users SET name = ?, class_language = ?, zh_default = ?, zh_script = COALESCE(?, zh_script) WHERE id = ?")
      .run(s.name, s.classLanguage, s.zhDefault ? 1 : 0, s.zhScript ?? null, id);
  }

  /* ---- the profile and consents asked for after the first sign-in (profile.ts) ---- */
  profile(userId: string) { return this.db.prepare("SELECT * FROM profiles WHERE user_id = ?").get(userId) as ProfileRow | undefined; }
  /* Saves the fields given and the consents given, in one go. A consent is logged (consents) when it is answered the first
     time or changes; saving it unchanged keeps its time. */
  saveProfile(userId: string, fields: ProfileFields, consents: { marketing?: boolean; survey?: boolean }, o: { wording: string }) {
    this.tx(() => {
      const at = now();
      this.db.prepare("INSERT OR IGNORE INTO profiles (user_id, updated_at) VALUES (?, ?)").run(userId, at);
      const source = this.profile(userId)!.saved_at ? "change" : "first";
      const cols = (Object.keys(fields) as (keyof ProfileFields)[]).filter(k => fields[k] !== undefined);
      if (cols.length) this.db.prepare(`UPDATE profiles SET ${cols.map(c => c + " = ?").join(", ")}, updated_at = ? WHERE user_id = ?`).run(...cols.map(c => fields[c] ?? null), at, userId);
      const row = this.profile(userId)!;
      for (const kind of ["marketing", "survey"] as const) {
        const want = consents[kind];
        if (want === undefined || row[`consent_${kind}`] === (want ? 1 : 0)) continue;
        this.db.prepare(`UPDATE profiles SET consent_${kind} = ?, consent_${kind}_at = ? WHERE user_id = ?`).run(want ? 1 : 0, at, userId);
        this.db.prepare("INSERT INTO consents (user_id, kind, given, wording, source, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(userId, kind, want ? 1 : 0, o.wording, source, at);
      }
      this.db.prepare("UPDATE profiles SET saved_at = COALESCE(saved_at, ?), updated_at = ? WHERE user_id = ?").run(at, at, userId);
    });
    return this.profile(userId)!;
  }
  /* "Skip for now": kept, so the student is not asked again on another device. */
  skipProfile(userId: string) {
    const at = now();
    this.db.prepare(`INSERT INTO profiles (user_id, skipped_at, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET skipped_at = COALESCE(skipped_at, excluded.skipped_at)`).run(userId, at, at);
  }
  consentLog(userId?: string) {
    return (userId ? this.db.prepare("SELECT * FROM consents WHERE user_id = ? ORDER BY id").all(userId) : this.db.prepare("SELECT * FROM consents ORDER BY id").all()) as unknown as ConsentRow[];
  }
  /* Every account that has signed in with an email, with its profile (null fields when it has none). */
  accountsWithProfiles() {
    return this.db.prepare(`SELECT users.id, users.signed_up_at, profiles.saved_at, profiles.skipped_at, profiles.consent_marketing, profiles.consent_survey
      FROM users LEFT JOIN profiles ON profiles.user_id = users.id WHERE users.email IS NOT NULL ORDER BY users.signed_up_at`).all() as unknown as
      { id: string; signed_up_at: string | null; saved_at: string | null; skipped_at: string | null; consent_marketing: number | null; consent_survey: number | null }[];
  }

  /* ---- codes sent by email to sign in ---- */
  /* One code per address: a new one replaces the last. */
  saveLoginCode(email: string, codeHash: string, expiresAt: string) {
    this.tx(() => {
      this.db.prepare(`INSERT INTO login_codes (email, code_hash, expires_at, tries, created_at) VALUES (?, ?, ?, 0, ?)
        ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0, created_at = excluded.created_at`).run(email, codeHash, expiresAt, now());
      this.db.prepare("INSERT INTO code_sends (email, created_at) VALUES (?, ?)").run(email, now());
      this.db.prepare("DELETE FROM code_sends WHERE created_at < ?").run(new Date(Date.now() - 86400_000).toISOString());
    });
  }
  loginCode(email: string) { return this.db.prepare("SELECT * FROM login_codes WHERE email = ?").get(email) as LoginCodeRow | undefined; }
  /* A wrong try; returns how many there have been. */
  wrongCode(email: string) {
    this.db.prepare("UPDATE login_codes SET tries = tries + 1 WHERE email = ?").run(email);
    return this.loginCode(email)?.tries ?? 0;
  }
  dropLoginCode(email: string) { this.db.prepare("DELETE FROM login_codes WHERE email = ?").run(email); }
  /* Codes sent since a time: to one address, or (email null) to all. */
  codesSent(email: string | null, sinceIso: string) {
    const r = email === null ? this.db.prepare("SELECT COUNT(*) AS n FROM code_sends WHERE created_at >= ?").get(sinceIso)
      : this.db.prepare("SELECT COUNT(*) AS n FROM code_sends WHERE email = ? AND created_at >= ?").get(email, sinceIso);
    return Number((r as { n: number }).n);
  }
  lastCodeSent(email: string) { return (this.db.prepare("SELECT MAX(created_at) AS at FROM code_sends WHERE email = ?").get(email) as { at: string | null }).at; }

  /* ---- payment (Stripe Checkout, one-time payments). The passes table is left from the plans before 2026-11-29: only
     when an old pass ended is read (oldPassUntil). ---- */
  /* When the student's pass of before 2026-11-29 ended, or ends (ISO); null when they had none. */
  oldPassUntil(userId: string) { return (this.db.prepare("SELECT until FROM passes WHERE user_id = ?").get(userId) as { until: string } | undefined)?.until ?? null; }
  /* The student's semester passes that were paid (billing.ts takeBackTerm: which one pays for the pass after a refund). */
  paidTerms(userId: string) {
    return this.db.prepare("SELECT * FROM checkouts WHERE user_id = ? AND kind = 'term' AND status = 'complete' ORDER BY done_at").all(userId) as unknown as CheckoutRow[];
  }
  /* Whether the student has paid a top up, ever (billing.ts keepsForGood). */
  paidTopUp(userId: string) { return !!this.db.prepare("SELECT 1 FROM checkouts WHERE user_id = ? AND kind = 'topup' AND status = 'complete' LIMIT 1").get(userId); }
  addCheckout(c: Pick<CheckoutRow, "id" | "user_id" | "card"> & Partial<Pick<CheckoutRow, "plan" | "days" | "kind" | "amount">>) {
    this.db.prepare("INSERT OR IGNORE INTO checkouts (id, user_id, card, mode, status, created_at, plan, days, kind, amount) VALUES (?, ?, ?, 'payment', 'open', ?, ?, ?, ?, ?)")
      .run(c.id, c.user_id, c.card, now(), c.plan ?? null, c.days ?? null, c.kind ?? null, c.amount ?? null);
  }
  checkout(id: string) { return this.db.prepare("SELECT * FROM checkouts WHERE id = ?").get(id) as CheckoutRow | undefined; }
  checkoutByPayment(paymentIntent: string) { return this.db.prepare("SELECT * FROM checkouts WHERE payment_intent = ?").get(paymentIntent) as CheckoutRow | undefined; }
  /* The payment of a Checkout that was paid (inside closeCheckout's `then`, so not a transaction of its own). */
  setPayment(id: string, paymentIntent: string | null) { this.db.prepare("UPDATE checkouts SET payment_intent = ? WHERE id = ?").run(paymentIntent, id); }
  /* The share of the payment given back so far (refunds, a dispute lost). */
  setReturned(id: string, share: number) { this.db.prepare("UPDATE checkouts SET returned = ? WHERE id = ?").run(share, id); }
  openCheckouts(userId: string, sinceIso: string) {
    return this.db.prepare("SELECT * FROM checkouts WHERE user_id = ? AND status = 'open' AND created_at >= ? ORDER BY created_at").all(userId, sinceIso) as unknown as CheckoutRow[];
  }
  /* open -> another status, once: false when it had already left "open" (the same news came twice). `then` runs in the
     same transaction, only when the status changed here. */
  closeCheckout(id: string, status: "complete" | "expired" | "failed", then?: () => void) {
    return this.tx(() => {
      const changed = Number(this.db.prepare("UPDATE checkouts SET status = ?, done_at = ? WHERE id = ? AND status = 'open'").run(status, now(), id).changes) > 0;
      if (changed && then) then();
      return changed;
    });
  }
  /* ---- courses ---- */
  createCourse(userId: string, id: string, code: string, name: string, color: string | null): CourseRow {
    this.db.prepare("INSERT INTO courses (id, user_id, code, name, color, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, userId, code, name, color, now());
    return this.course(userId, id)!;
  }
  course(userId: string, id: string) { return this.db.prepare("SELECT * FROM courses WHERE id = ? AND user_id = ?").get(id, userId) as CourseRow | undefined; }
  courseExists(id: string) { return !!this.db.prepare("SELECT 1 FROM courses WHERE id = ?").get(id); }
  courses(userId: string) { return this.db.prepare("SELECT * FROM courses WHERE user_id = ? ORDER BY created_at").all(userId) as unknown as CourseRow[]; }
  courseById(id: string) { return this.db.prepare("SELECT * FROM courses WHERE id = ?").get(id) as CourseRow | undefined; }
  updateCourse(id: string, code: string, name: string) { this.db.prepare("UPDATE courses SET code = ?, name = ? WHERE id = ?").run(code, name, id); }
  /* The course, and with it (ON DELETE CASCADE) its lectures, their notes and everything else in the database. */
  deleteCourse(id: string) { this.db.prepare("DELETE FROM courses WHERE id = ?").run(id); }
  /* Lectures of a course, oldest first (the order they were taught). */
  courseLectures(courseId: string) { return this.db.prepare("SELECT * FROM lectures WHERE course_id = ? ORDER BY created_at, rowid").all(courseId) as unknown as LectureRow[]; }
  /* Whether a live recording in this course received a piece of audio since a time: a recording in progress. */
  recordingIn(courseId: string, sinceIso: string) {
    return !!this.db.prepare(`SELECT 1 FROM chunks JOIN lectures ON lectures.id = chunks.lecture_id
      WHERE lectures.course_id = ? AND lectures.status = 'recording' AND chunks.created_at >= ? LIMIT 1`).get(courseId, sinceIso);
  }

  /* ---- lectures ---- */
  createLecture(l: Pick<LectureRow, "id" | "user_id" | "course_id" | "title" | "language" | "source"> & { auto_title?: boolean }): LectureRow {
    this.db.prepare("INSERT INTO lectures (id, user_id, course_id, title, language, source, status, created_at, auto_title) VALUES (?, ?, ?, ?, ?, ?, 'recording', ?, ?)")
      .run(l.id, l.user_id, l.course_id, l.title, l.language, l.source, now(), l.auto_title ? 1 : 0);
    return this.lecture(l.id)!;
  }
  lecture(id: string) { return this.db.prepare("SELECT * FROM lectures WHERE id = ?").get(id) as LectureRow | undefined; }
  userLecture(userId: string, id: string) { return this.db.prepare("SELECT * FROM lectures WHERE id = ? AND user_id = ?").get(id, userId) as LectureRow | undefined; }
  lectures(userId: string) { return this.db.prepare("SELECT * FROM lectures WHERE user_id = ? ORDER BY created_at DESC, rowid DESC").all(userId) as unknown as LectureRow[]; }
  lecturesWithStatus(status: LectureStatus) { return this.db.prepare("SELECT * FROM lectures WHERE status = ?").all(status) as unknown as LectureRow[]; }
  setRecording(id: string, file: string) { this.db.prepare("UPDATE lectures SET recording_file = ? WHERE id = ?").run(file, id); }
  setHasSlides(id: string) { this.db.prepare("UPDATE lectures SET has_slides = 1 WHERE id = ?").run(id); }
  setSource(id: string, source: Source) { this.db.prepare("UPDATE lectures SET source = ? WHERE id = ?").run(source, id); }
  setDuration(id: string, seconds: number) { this.db.prepare("UPDATE lectures SET duration = ? WHERE id = ?").run(seconds, id); }
  /* Moves a lecture to processing only from the given states; false when it was not in one of them (someone else moved it first). */
  startProcessing(id: string, from: LectureStatus[], clientDuration?: number | null) {
    const marks = from.map(() => "?").join(",");
    const r = this.db.prepare(`UPDATE lectures SET status = 'processing', error = NULL, finished_at = COALESCE(finished_at, ?), client_duration = COALESCE(?, client_duration) WHERE id = ? AND status IN (${marks})`)
      .run(now(), clientDuration ?? null, id, ...from);
    return Number(r.changes) > 0;
  }
  renameLecture(id: string, title: string) { this.db.prepare("UPDATE lectures SET title = ?, auto_title = 0 WHERE id = ?").run(title, id); }
  moveLecture(id: string, courseId: string) { this.db.prepare("UPDATE lectures SET course_id = ? WHERE id = ?").run(courseId, id); }
  /* contentKey: the video the link is to, when it can be matched (dedupe.ts linkKey). */
  setLink(id: string, url: string, contentKey: string | null = null) { this.db.prepare("UPDATE lectures SET link = ?, content_key = ? WHERE id = ?").run(url, contentKey, id); }
  /* The file uploaded (dedupe.ts fileKey): set with each upload, which replaces the one before. */
  setContentKey(id: string, contentKey: string) { this.db.prepare("UPDATE lectures SET content_key = ? WHERE id = ?").run(contentKey, id); }
  /* The recording time it used is given back by the pipeline (billing.ts failed): the student got nothing from it. */
  setFailed(id: string, error: string, publicError: string | null = null) {
    this.db.prepare("UPDATE lectures SET status = 'failed', error = ?, public_error = ? WHERE id = ?").run(error.slice(0, 2000), publicError, id);
  }
  deleteLecture(id: string) { this.db.prepare("DELETE FROM lectures WHERE id = ?").run(id); }
  /* Live recordings (record, tab) started since a time, for the minutes recorded today (GET /home usage). A failed one is
     left out: the student got no notes from it (retest of 2026-11-23). Try again counts it again. */
  liveLecturesSince(userId: string, sinceIso: string) {
    return this.db.prepare("SELECT * FROM lectures WHERE user_id = ? AND source IN ('record', 'tab') AND status != 'failed' AND created_at >= ?").all(userId, sinceIso) as unknown as LectureRow[];
  }

  /* ---- sharing ---- */
  setShare(id: string, shareId: string, url: string) { this.db.prepare("UPDATE lectures SET share_id = ?, share_url = ? WHERE id = ?").run(shareId, url, id); }
  clearShare(id: string) { this.db.prepare("UPDATE lectures SET share_id = NULL, share_url = NULL WHERE id = ?").run(id); }
  lectureByShare(shareId: string) { return this.db.prepare("SELECT * FROM lectures WHERE share_id = ?").get(shareId) as LectureRow | undefined; }
  /* The copy this student already saved of a shared lecture. */
  copyOf(userId: string, sourceId: string) { return this.db.prepare("SELECT * FROM lectures WHERE user_id = ? AND copied_from = ? ORDER BY rowid LIMIT 1").get(userId, sourceId) as LectureRow | undefined; }
  /* A copy of a lecture's notes in another student's course: the notes (without the recording or the owner's progress)
     and the dated alerts. Points the owner added are no longer "mine": they are not the reader's. Nor are the owner's
     stars and what Halfold wrote before the owner's edits (notes/edits.ts publicPoint); the points keep their ids. It
     keeps the class date, and counts as an upload; it uses no recording time (copied_from, billing.ts counted). */
  copyLecture(src: LectureRow, detail: Detail, to: { id: string; userId: string; courseId: string }) {
    return this.tx(() => {
      this.db.prepare(`INSERT INTO lectures (id, user_id, course_id, title, language, source, status, duration, client_duration, created_at, finished_at, copied_from)
        VALUES (?, ?, ?, ?, ?, 'upload', 'ready', ?, ?, ?, ?, ?)`).run(to.id, to.userId, to.courseId, src.title, src.language, src.duration, src.client_duration, src.created_at, src.finished_at, src.id);
      const { audio: _a, progress: _p, ...notes } = detail;
      notes.sections = notes.sections.map(sec => ({ ...sec, points: sec.points.map(pt => { const { mine: _m, ...rest } = publicPoint(pt); return rest; }) }));
      this.db.prepare("INSERT INTO details (lecture_id, detail_json, created_at) VALUES (?, ?, ?)").run(to.id, JSON.stringify(notes), now());
      this.db.prepare("INSERT INTO upcoming (lecture_id, date, kind, text, t) SELECT ?, date, kind, text, t FROM upcoming WHERE lecture_id = ?").run(to.id, src.id);
      return this.lecture(to.id)!;
    });
  }

  /* ---- slides sent after the notes (API-CHANGES.md section 3) ---- */
  /* ready -> processing, marked as matching slides to the notes; false when the lecture was not ready. */
  startRefile(id: string) {
    return Number(this.db.prepare("UPDATE lectures SET status = 'processing', refile = 1, has_slides = 1, error = NULL WHERE id = ? AND status = 'ready'").run(id).changes) > 0;
  }
  /* The notes under the slides, and ready again. Does nothing when the lecture was deleted meanwhile. */
  saveRefiled(id: string, detail: Detail) {
    return this.tx(() => {
      if (!this.lecture(id)) return false;
      this.db.prepare("UPDATE details SET detail_json = ? WHERE lecture_id = ?").run(JSON.stringify(giveIds(detail)), id);
      this.db.prepare("UPDATE lectures SET status = 'ready', refile = 0, error = NULL WHERE id = ?").run(id);
      return true;
    });
  }
  /* Matching failed: ready again with the notes as they were, without slides. */
  refileFailed(id: string, error: string) {
    this.db.prepare("UPDATE lectures SET status = 'ready', refile = 0, has_slides = 0, error = ? WHERE id = ?").run(error.slice(0, 2000), id);
  }

  /* ---- live recording: chunks, the live transcript and its alerts ---- */
  /* false when this (lecture, seq) was already there: the browser sent it again. */
  addChunk(lectureId: string, seq: number, bytes: number) {
    return this.tx(() => {
      const r = this.db.prepare("INSERT OR IGNORE INTO chunks (lecture_id, seq, bytes, created_at) VALUES (?, ?, ?, ?)").run(lectureId, seq, bytes, now());
      if (!Number(r.changes)) return false;
      this.db.prepare("UPDATE lectures SET chunk_bytes = chunk_bytes + ? WHERE id = ?").run(bytes, lectureId);
      return true;
    });
  }
  hasChunk(lectureId: string, seq: number) { return !!this.db.prepare("SELECT 1 FROM chunks WHERE lecture_id = ? AND seq = ?").get(lectureId, seq); }
  chunkSeqs(lectureId: string) { return (this.db.prepare("SELECT seq FROM chunks WHERE lecture_id = ? ORDER BY seq").all(lectureId) as { seq: number }[]).map(r => r.seq); }
  /* Saves one live transcription round, unless the lecture is gone or another round already moved on from `from`. */
  saveLiveRound(lectureId: string, r: LiveRound) {
    return this.tx(() => {
      const l = this.lecture(lectureId);
      if (!l || l.live_from !== r.from) return false;
      const line = this.db.prepare("INSERT INTO live_lines (lecture_id, t, text) VALUES (?, ?, ?)");
      for (const x of r.lines) line.run(lectureId, x.t, x.text);
      const alert = this.db.prepare("INSERT INTO live_alerts (lecture_id, t, kind, text) VALUES (?, ?, ?, ?)");
      for (const a of r.alerts) alert.run(lectureId, a.t, a.kind, a.text);
      const gaps = r.gap ? JSON.stringify([...liveGaps(l.live_gaps), r.gap]) : l.live_gaps;
      this.db.prepare("UPDATE lectures SET live_from = ?, live_audio = MAX(live_audio, ?), live_held = ?, live_gaps = ? WHERE id = ?")
        .run(r.next, r.audioEnd, r.held.length ? JSON.stringify(r.held) : null, gaps, lectureId);
      return true;
    });
  }
  setLiveAudio(lectureId: string, seconds: number) { this.db.prepare("UPDATE lectures SET live_audio = MAX(live_audio, ?) WHERE id = ?").run(seconds, lectureId); }
  setLiveLimit(lectureId: string, state: number) { this.db.prepare("UPDATE lectures SET live_limit = MAX(live_limit, ?) WHERE id = ?").run(state, lectureId); }
  addLiveAlert(lectureId: string, a: Alert) { this.db.prepare("INSERT INTO live_alerts (lecture_id, t, kind, text) VALUES (?, ?, ?, ?)").run(lectureId, a.t, a.kind, a.text); }
  /* What the reply to chunk `seq` carries: lines and alerts not sent yet, now marked as sent with this chunk, and those
     already sent with it (the reply to a chunk sent twice carries the same lines, in case the first reply was lost). */
  takeLive(lectureId: string, seq: number): { segments: Line[]; alerts: Alert[] } {
    return this.tx(() => {
      this.db.prepare("UPDATE live_lines SET sent_seq = ? WHERE lecture_id = ? AND sent_seq IS NULL").run(seq, lectureId);
      this.db.prepare("UPDATE live_alerts SET sent_seq = ? WHERE lecture_id = ? AND sent_seq IS NULL").run(seq, lectureId);
      const segments = this.db.prepare("SELECT t, text FROM live_lines WHERE lecture_id = ? AND sent_seq = ? ORDER BY t, id").all(lectureId, seq) as unknown as Line[];
      const alerts = this.db.prepare("SELECT t, kind, text FROM live_alerts WHERE lecture_id = ? AND sent_seq = ? ORDER BY t, id").all(lectureId, seq) as unknown as Alert[];
      return { segments: segments.map(x => ({ t: x.t, text: x.text })), alerts: alerts.map(x => ({ t: x.t, kind: x.kind, text: x.text })) };
    });
  }
  liveLines(lectureId: string, since = 0) {
    return (this.db.prepare("SELECT t, text FROM live_lines WHERE lecture_id = ? AND t >= ? ORDER BY t, id").all(lectureId, since) as unknown as Line[]).map(x => ({ t: x.t, text: x.text }));
  }
  liveAlerts(lectureId: string) {
    return (this.db.prepare("SELECT t, kind, text FROM live_alerts WHERE lecture_id = ? ORDER BY t, id").all(lectureId) as unknown as Alert[]).map(x => ({ t: x.t, kind: x.kind, text: x.text }));
  }

  /* ---- kept recordings ---- */
  readyLecturesWithAudio() { return this.db.prepare("SELECT * FROM lectures WHERE status = 'ready' AND audio_expired = 0").all() as unknown as LectureRow[]; }
  setAudioExpired(id: string) { this.db.prepare("UPDATE lectures SET audio_expired = 1 WHERE id = ?").run(id); }

  /* ---- files kept in object storage (files.ts R2FileStore) ----
     remote_files: a lecture's file that is in R2 and no longer on this disk. Its row goes with the lecture.
     remote_deletes: objects to delete from R2 that could not be deleted yet (R2 did not answer); tried again later. */
  isRemote(lectureId: string, name: string) { return !!this.db.prepare("SELECT 1 FROM remote_files WHERE lecture_id = ? AND name = ?").get(lectureId, name); }
  addRemote(lectureId: string, name: string, bytes: number) {
    this.db.prepare("INSERT OR REPLACE INTO remote_files (lecture_id, name, bytes, created_at) VALUES (?, ?, ?, ?)").run(lectureId, name, bytes, now());
  }
  dropRemote(lectureId: string, name: string) { this.db.prepare("DELETE FROM remote_files WHERE lecture_id = ? AND name = ?").run(lectureId, name); }
  remoteTotals() {
    const r = this.db.prepare("SELECT COUNT(*) AS files, COALESCE(SUM(bytes), 0) AS bytes FROM remote_files").get() as { files: number; bytes: number };
    return { files: r.files, bytes: r.bytes };
  }
  queueRemoteDelete(key: string) { this.db.prepare("INSERT OR IGNORE INTO remote_deletes (key, created_at) VALUES (?, ?)").run(key, now()); }
  remoteDeletes() { return this.db.prepare("SELECT key, tries FROM remote_deletes ORDER BY created_at").all() as { key: string; tries: number }[]; }
  remoteDeleted(key: string) { this.db.prepare("DELETE FROM remote_deletes WHERE key = ?").run(key); }
  remoteDeleteFailed(key: string, error: string) { this.db.prepare("UPDATE remote_deletes SET tries = tries + 1, error = ? WHERE key = ?").run(error.slice(0, 500), key); }

  /* ---- transcript, notes, upcoming dates ---- */
  saveTranscript(lectureId: string, provider: string, model: string, lines: Line[]) {
    this.db.prepare("INSERT OR REPLACE INTO transcripts (lecture_id, provider, model, lines_json, created_at) VALUES (?, ?, ?, ?, ?)").run(lectureId, provider, model, JSON.stringify(lines), now());
  }
  transcript(lectureId: string) {
    const r = this.db.prepare("SELECT lines_json FROM transcripts WHERE lecture_id = ?").get(lectureId) as { lines_json: string } | undefined;
    return r ? JSON.parse(r.lines_json) as Line[] : null;
  }

  /* ---- the same recording, already transcribed for another lecture (dedupe.ts) ---- */
  /* Other lectures of the recording `contentKey` in the class language `language` that have a transcript: those with
     notes that can be copied (original_json) first, then the oldest first. */
  sameRecording(contentKey: string, language: string, notId: string) {
    return this.db.prepare(`SELECT lectures.*, details.original_json IS NOT NULL AS has_original FROM lectures
      JOIN transcripts ON transcripts.lecture_id = lectures.id LEFT JOIN details ON details.lecture_id = lectures.id
      WHERE lectures.content_key = ? AND lectures.language = ? AND lectures.id <> ?
      ORDER BY has_original DESC, lectures.created_at, lectures.rowid`).all(contentKey, language, notId) as unknown as (LectureRow & { has_original: number })[];
  }
  /* Copies another lecture's transcript as this lecture's own and notes where it came from. null when either lecture is gone. */
  reuseTranscript(lectureId: string, fromId: string) {
    return this.tx(() => {
      if (!this.lecture(lectureId)) return null;
      const r = this.db.prepare("INSERT OR REPLACE INTO transcripts (lecture_id, provider, model, lines_json, created_at) SELECT ?, provider, model, lines_json, ? FROM transcripts WHERE lecture_id = ?")
        .run(lectureId, now(), fromId);
      if (!Number(r.changes)) return null;
      this.db.prepare("UPDATE lectures SET reused_from = ? WHERE id = ?").run(fromId, lectureId);
      return this.transcript(lectureId);
    });
  }
  originalNotes(lectureId: string) {
    const r = this.db.prepare("SELECT original_json FROM details WHERE lecture_id = ?").get(lectureId) as { original_json: string | null } | undefined;
    return r?.original_json ? JSON.parse(r.original_json) as OriginalNotes : null;
  }
  classRecordings() { return this.db.prepare("SELECT * FROM class_recordings ORDER BY created_at, rowid").all() as unknown as ClassRecordingRow[]; }

  /* Notes, the dated alerts and status ready in one transaction. Does nothing when the lecture was deleted meanwhile. */
  /* title: the model's title for the lecture; it replaces the title only while that is still the automatic one.
     original: the notes as the model wrote them, kept for the next lecture of the same recording (dedupe.ts); null when
     they cannot be copied (no content key, or written with slides). notesFrom: the lecture of the same recording the
     notes were copied from, when they were not written for this one. */
  saveNotes(lectureId: string, detail: Detail, dated: Dated[], title: string | null = null, o: { original?: OriginalNotes | null; notesFrom?: string } = {}) {
    this.db.exec("BEGIN");
    try {
      const l = this.lecture(lectureId);
      if (!l) { this.db.exec("ROLLBACK"); return false; }
      /* Every point gets its id here (notes/edits.ts giveIds); the original kept for reuse has none, so a lecture that
         reuses it gets ids of its own. */
      this.db.prepare("INSERT OR REPLACE INTO details (lecture_id, detail_json, original_json, created_at) VALUES (?, ?, ?, ?)")
        .run(lectureId, JSON.stringify(giveIds(structuredClone(detail))), o.original ? JSON.stringify(o.original) : null, now());
      this.db.prepare("DELETE FROM upcoming WHERE lecture_id = ?").run(lectureId);
      const ins = this.db.prepare("INSERT INTO upcoming (lecture_id, date, kind, text, t) VALUES (?, ?, ?, ?, ?)");
      for (const u of dated) ins.run(lectureId, u.date, u.kind, u.text, u.t);
      this.db.prepare("UPDATE lectures SET status = 'ready', error = NULL WHERE id = ?").run(lectureId);
      if (title) this.db.prepare("UPDATE lectures SET title = ?, auto_title = 0 WHERE id = ? AND auto_title = 1").run(title.slice(0, 200), lectureId);
      /* The class this recording belongs to: that of the lecture it reused, or its own. */
      const from = l.reused_from ?? o.notesFrom;
      const classId = from ? (this.db.prepare("SELECT class_id FROM class_recordings WHERE lecture_id = ?").get(from) as { class_id: string } | undefined)?.class_id ?? from : l.id;
      this.db.prepare(`INSERT INTO class_recordings (lecture_id, user_id, class_id, match_on, reused, created_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(lecture_id) DO UPDATE SET class_id = excluded.class_id, match_on = excluded.match_on, reused = excluded.reused`)
        .run(lectureId, l.user_id, classId, l.content_key ? l.content_key.startsWith("file:") ? "file" : "link" : null, o.notesFrom ? "notes" : from ? "transcript" : "none", now());
      this.db.exec("COMMIT"); return true;
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
  detail(lectureId: string) {
    const r = this.db.prepare("SELECT detail_json FROM details WHERE lecture_id = ?").get(lectureId) as { detail_json: string } | undefined;
    if (!r) return null;
    const d = JSON.parse(r.detail_json) as Detail;
    if (Array.isArray(d.quiz)) d.quiz = mixQuiz(d.quiz);   // the right answer is not always first (notes/mix.ts)
    /* The section labels from the pages of their points (normalize.ts slideLabels), also for notes written before. */
    if (d.slides && d.slides.length && Array.isArray(d.sections)) {
      const labels = slideLabels(d.sections);
      d.sections = d.sections.map((s, i) => { const { slides: _old, ...rest } = s; return labels[i] ? { ...rest, slides: labels[i] } : rest; });
    }
    return d;
  }
  /* Changes the notes in one transaction: `change` gets the stored notes and edits them in place. An error thrown by
     `change` (a point that is not there) leaves them as they were. Notes saved before points had ids get them here, and
     so does a point `change` adds without one. */
  editDetail<T>(lectureId: string, change: (d: Detail) => T): T {
    return this.tx(() => {
      const d = this.detail(lectureId);
      if (!d) throw new Error("no notes");
      giveIds(d);
      const out = change(d);
      giveIds(d);
      this.db.prepare("UPDATE details SET detail_json = ? WHERE lecture_id = ?").run(JSON.stringify(d), lectureId);
      return out;
    });
  }
  /* Every point in the notes of a student's lectures (of one course when courseId is given), newest lecture first, in the
     order of the notes (GET /search). */
  notePoints(userId: string, courseId: string | null = null) {
    return this.db.prepare(`SELECT lectures.id AS lecture, json_extract(p.value, '$.text') AS text, json_extract(p.value, '$.t') AS t
      FROM lectures JOIN details ON details.lecture_id = lectures.id, json_each(details.detail_json, '$.sections') AS s, json_each(s.value, '$.points') AS p
      WHERE lectures.user_id = ? AND (? IS NULL OR lectures.course_id = ?)
      ORDER BY lectures.created_at DESC, lectures.rowid DESC, s.key, p.key`).all(userId, courseId, courseId) as unknown as { lecture: string; text: string | null; t: number | null }[];
  }
  /* The notes and transcript of a student's lectures (of one course when courseId is given) as GET /lectures/:id shows
     them, newest first, for the find page (GET /search?find=1, find.ts): not a study pack whose notes are being written
     again from a recording added to it, which has none to show then. Each lecture's JSON is parsed only when the search
     gets to it, so a search that has found its 80 lectures parses no more. */
  *findable(userId: string, courseId: string | null): Generator<FindLecture> {
    const rows = this.db.prepare(`SELECT lectures.id, lectures.title, json_extract(details.detail_json, '$.kind') AS kind,
        json_extract(details.detail_json, '$.sections') AS sections, json_extract(details.detail_json, '$.transcript') AS transcript
      FROM lectures JOIN details ON details.lecture_id = lectures.id
      WHERE lectures.user_id = ? AND (? IS NULL OR lectures.course_id = ?) AND NOT (lectures.status = 'processing' AND lectures.refile = 0)
      ORDER BY lectures.created_at DESC, lectures.rowid DESC`).all(userId, courseId, courseId) as unknown as { id: string; title: string; kind: string | null; sections: string | null; transcript: string | null }[];
    for (const r of rows) yield {
      id: r.id, title: r.title, ...(r.kind === "slides" ? { kind: "slides" as const } : {}),
      sections: r.sections ? JSON.parse(r.sections) : [], transcript: r.transcript ? JSON.parse(r.transcript) : []
    };
  }
  /* The exam radar from a day on: dates said in the student's lectures and dates they added by hand (radar_dates), by date. */
  upcoming(userId: string, fromDate: string) {
    return this.db.prepare(`SELECT * FROM (
      SELECT upcoming.lecture_id, upcoming.date, upcoming.kind, upcoming.text, upcoming.t, courses.code AS course_code, NULL AS id, lectures.created_at AS made
        FROM upcoming JOIN lectures ON lectures.id = upcoming.lecture_id JOIN courses ON courses.id = lectures.course_id WHERE lectures.user_id = ? AND upcoming.date >= ?
      UNION ALL
      SELECT NULL, radar_dates.date, radar_dates.kind, radar_dates.text, NULL, courses.code, radar_dates.id, radar_dates.created_at
        FROM radar_dates JOIN courses ON courses.id = radar_dates.course_id WHERE radar_dates.user_id = ? AND radar_dates.date >= ?)
      ORDER BY date, made, t`).all(userId, fromDate, userId, fromDate).map(r => { const { made: _m, ...row } = r as unknown as UpcomingRow & { made: string }; return row; });
  }
  /* Exam radar dates added by hand (retest of 2026-11-23: the radar only had what lecturers said). */
  addRadarDate(d: { id: string; userId: string; courseId: string; date: string; kind: string; text: string }) {
    this.db.prepare("INSERT INTO radar_dates (id, user_id, course_id, date, kind, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(d.id, d.userId, d.courseId, d.date, d.kind, d.text, now());
  }
  deleteRadarDate(userId: string, id: string) {
    return Number(this.db.prepare("DELETE FROM radar_dates WHERE id = ? AND user_id = ?").run(id, userId).changes) > 0;
  }

  /* ---- study progress and feedback ---- */
  /* quizScore null keeps the last score: the front end sends one only when a quiz round was finished. */
  saveProgress(lectureId: string, known: number[], quizScore: number | null) {
    this.db.prepare(`INSERT INTO progress (lecture_id, known_json, quiz_score, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(lecture_id) DO UPDATE SET known_json = excluded.known_json, quiz_score = COALESCE(excluded.quiz_score, progress.quiz_score), updated_at = excluded.updated_at`)
      .run(lectureId, JSON.stringify(known), quizScore, now());
  }
  progress(lectureId: string) {
    const r = this.db.prepare("SELECT known_json, quiz_score FROM progress WHERE lecture_id = ?").get(lectureId) as { known_json: string; quiz_score: number | null } | undefined;
    return r ? { known: JSON.parse(r.known_json) as number[], quizScore: r.quiz_score } : null;
  }
  /* One flashcard known or not, from the Review page (PUT /lectures/:id/cards/known): the other cards and the quiz score stay. */
  setCardKnown(lectureId: string, index: number, known: boolean) {
    const p = this.progress(lectureId), set = new Set(p ? p.known : []);
    if (known) set.add(index); else set.delete(index);
    this.saveProgress(lectureId, [...set].sort((a, b) => a - b), null);
  }
  /* Every flashcard not marked as known, in the student's lectures with notes: newest lecture first, each lecture's cards
     in their order (GET /review; its count is reviewCount in GET /home). */
  reviewCards(userId: string): ReviewCard[] {
    const rows = this.db.prepare(`SELECT lectures.id AS lecture_id, lectures.title AS title, f.key AS idx, json_extract(f.value, '$.q') AS q, json_extract(f.value, '$.a') AS a, progress.known_json AS known
      FROM lectures JOIN details ON details.lecture_id = lectures.id CROSS JOIN json_each(details.detail_json, '$.flashcards') AS f LEFT JOIN progress ON progress.lecture_id = lectures.id
      WHERE lectures.user_id = ? ORDER BY lectures.created_at DESC, lectures.rowid DESC, f.key`).all(userId) as unknown as { lecture_id: string; title: string; idx: number; q: unknown; a: unknown; known: string | null }[];
    const known = new Map<string, Set<number>>(), out: ReviewCard[] = [];
    for (const r of rows) {
      if (typeof r.q !== "string" || typeof r.a !== "string" || !r.q || !r.a) continue;
      let k = known.get(r.lecture_id);
      if (!k) { k = new Set(r.known ? JSON.parse(r.known) as number[] : []); known.set(r.lecture_id, k); }
      if (!k.has(Number(r.idx))) out.push({ lectureId: r.lecture_id, lecture: r.title, index: Number(r.idx), q: r.q, a: r.a });
    }
    return out;
  }

  /* ---- marks made while recording (POST /lectures/:id/marks) ---- */
  /* The same moment marked the same way twice is kept once. false when it was there already. */
  addMark(lectureId: string, t: number, kind: MarkKind) {
    return Number(this.db.prepare("INSERT OR IGNORE INTO marks (lecture_id, t, kind, created_at) VALUES (?, ?, ?, ?)").run(lectureId, t, kind, now()).changes) > 0;
  }
  /* Words typed in class (kind "note"). The same words at the same moment twice are kept once; false then. */
  addClassNote(lectureId: string, t: number, text: string) {
    return Number(this.db.prepare("INSERT OR IGNORE INTO class_notes (lecture_id, t, text, created_at) VALUES (?, ?, ?, ?)").run(lectureId, t, text, now()).changes) > 0;
  }
  /* The marks and the notes typed in class, by time; at the same moment, in the order they were made. */
  marks(lectureId: string): Mark[] {
    return (this.db.prepare(`SELECT t, kind, NULL AS text, 0 AS n FROM marks WHERE lecture_id = ?
      UNION ALL SELECT t, 'note', text, id FROM class_notes WHERE lecture_id = ? ORDER BY t, kind, n`).all(lectureId, lectureId) as unknown as (Mark & { text: string | null })[])
      .map(m => m.text === null ? { t: m.t, kind: m.kind } : { t: m.t, kind: m.kind, text: m.text });
  }
  markCount(lectureId: string) {
    return Number((this.db.prepare("SELECT (SELECT COUNT(*) FROM marks WHERE lecture_id = ?) + (SELECT COUNT(*) FROM class_notes WHERE lecture_id = ?) AS n").get(lectureId, lectureId) as { n: number }).n);
  }

  addFeedback(lectureId: string, userId: string, text: string) {
    this.db.prepare("INSERT INTO feedback (lecture_id, user_id, text, created_at) VALUES (?, ?, ?, ?)").run(lectureId, userId, text, now());
  }
  feedback(limit = 100) {
    return this.db.prepare(`SELECT feedback.*, lectures.title, courses.code AS course_code, users.name AS user_name FROM feedback
      JOIN lectures ON lectures.id = feedback.lecture_id JOIN courses ON courses.id = lectures.course_id JOIN users ON users.id = feedback.user_id
      ORDER BY feedback.id DESC LIMIT ?`).all(limit) as unknown as FeedbackRow[];
  }

  /* ---- review packs, one per course ---- */
  pack(courseId: string) { return this.db.prepare("SELECT * FROM packs WHERE course_id = ?").get(courseId) as PackRow | undefined; }
  packsWithStatus(status: PackRow["status"]) { return this.db.prepare("SELECT * FROM packs WHERE status = ?").all(status) as unknown as PackRow[]; }
  setPackProcessing(courseId: string) {
    this.db.prepare(`INSERT INTO packs (course_id, status, updated_at) VALUES (?, 'processing', ?)
      ON CONFLICT(course_id) DO UPDATE SET status = 'processing', error = NULL, updated_at = excluded.updated_at`).run(courseId, now());
  }
  /* lectureIds: the lectures the pack was made from, to tell later whether it still covers the course. */
  savePack(courseId: string, lectureIds: string[], pack: unknown) {
    const at = now();
    this.db.prepare("UPDATE packs SET status = 'ready', lecture_ids = ?, pack_json = ?, error = NULL, updated_at = ? WHERE course_id = ?")
      .run(lectureIds.join(" "), JSON.stringify(pack), at, courseId);
  }
  packFailed(courseId: string, error: string) { this.db.prepare("UPDATE packs SET status = 'failed', error = ?, updated_at = ? WHERE course_id = ?").run(error.slice(0, 2000), now(), courseId); }
  dropPack(courseId: string) { this.db.prepare("DELETE FROM packs WHERE course_id = ?").run(courseId); }

  /* ---- costs: kept after a lecture is deleted, so the totals stay right ---- */
  logCost(c: CostEntry) {
    this.db.prepare(`INSERT INTO costs (lecture_id, user_id, stage, provider, model, audio_seconds, input_tokens, cached_input_tokens, output_tokens, reasoning_tokens, usd, meta_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(c.lectureId, c.userId, c.stage, c.provider, c.model, c.audioSeconds ?? null, c.inputTokens ?? null,
      c.cachedInputTokens ?? null, c.outputTokens ?? null, c.reasoningTokens ?? null, c.usd, c.meta ? JSON.stringify(c.meta) : null, now());
  }
  costs() { return this.db.prepare("SELECT * FROM costs ORDER BY id").all() as unknown as CostRow[]; }
}
