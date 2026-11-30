/* Data shapes exchanged with the backend. Each one follows reference/INTEGRATION.md section 3 (and section 2 for replies). */

export type LectureStatus = "recording" | "processing" | "ready" | "failed";
export type ZhScript = "hant" | "hans";
/* "slides": a study pack made from the slide deck alone, with no recording; it becomes "upload" when a recording is added. */
export type Source = "record" | "tab" | "upload" | "link" | "slides";   // language is "en" | "zh" | "yue" | "en-zh" | "en-yue" | "auto" (state/app.ts LANGS)

/* 3.1 GET /home */
/* profile: the student's profile and consents (API-CHANGES.md 14), null until saved once; left out by a server that does not
   know about profiles. profileSkipped: the student chose "Skip for now" (on any device) and has not saved one since. */
export interface User { name: string; profile?: Profile | null; profileSkipped?: boolean }
export interface Course { id: string; code: string; name?: string; color?: string }
export interface Lecture {
  id: string;
  course: string;
  title: string;
  week?: number;
  date: string;              // shown as it is; the backend decides the format
  duration?: number;         // seconds
  status?: LectureStatus;
  shareUrl?: string | null;
  link?: string | null;      // the video link a "link" lecture was made from ("Open the original video")
  source?: Source;           // how the lecture was made; not on the shared page (API-CHANGES.md 10)
  error?: string;            // why a failed lecture failed, in a sentence for the student, when the backend knows (API-CHANGES.md 9)
}
/* A date on the exam radar. lecture and t: where the lecturer said it. id: a date the student added by hand
   (POST /upcoming); it has no lecture or time (null) and can be removed (DELETE /upcoming/:id). */
export interface Upcoming { date: string; kind: string; text: string; course: string; lecture: string | null; t: number | null; id?: string }
export interface Week { lectures: number; known: number; quiz: number; days?: number[] }
export interface Settings { classLanguage: string; zhDefault: boolean; zhScript?: ZhScript }
/* lecturesThisMonth / lecturesLimit: lectures counted this month and the plan's limit; missing when the plan has none.
   Our server no longer sends them (billing by weekly free time, 2026-11-29: see billing) and gives minutesLimit 1440,
   a whole day, so nothing is refused by it. */
export interface Usage { minutesToday: number; minutesLimit: number; audioDays?: number; lecturesThisMonth?: number; lecturesLimit?: number }
export interface Home {
  user: User;
  courses: Course[];
  lectures: Lecture[];
  upcoming: Upcoming[];
  week?: Week;
  settings?: Settings;
  usage?: Usage;
  today?: string;
  reviewCount?: number;      // flashcards not marked as known yet, in all the student's lectures (Review in the sidebar)
  schoolGuess?: SchoolGuess;   // the school the email address points to, while the student has not saved one
  features?: string[];       // "notes2": the server takes the 2026-11-26 note edits (API-CHANGES.md 17)
  billing?: BillingView;       // the student's plan and recording time (INTEGRATION.md 3.6); left out by a server without it
}

/* GET /home billing (the designer's INTEGRATION.md 3.6): every number worked out by the server. Seconds; money in units
   of the currency, to one decimal place; dates YYYY-MM-DD in Hong Kong time.
   free.leftSeconds: free time left this week (after what was owed from last week), promo time included; at 0 a
   new lecture that records is refused. paid: the weekly ceiling of paid plans and this week's use (every lecture that
   records). payg.method: "balance" while pay as you go is on, else null. term.endsOn: the last day of a pass bought now
   (or of the student's own pass), null when none is for sale. classFree: courses whose class reads the student's notes. */
export interface BillingView {
  plan: "free" | "payg" | "term"; currency: string;
  free: { weeklySeconds: number; leftSeconds: number; bonusSeconds: number; resetsOn: string };
  paid: { weeklySeconds: number; usedSeconds: number };
  payg: { ratePerHour: number; monthlyCap: number; monthSeconds: number; monthAmount: number; billOn: string;
          method: "balance" | null; cardLast4: string; balance: number; topUpOptions: number[] };
  term: { price: number; endsOn: string | null };
  classReaders: number;
  classFree: { courseId: string; code: string; readers: number; needed: number; free: boolean }[];
  promo: { applied: string | null; bonusSeconds: number };
  referral: { code: string; signups: number; paid: number; earned: number; sharePct: number; bonusSecondsPerSignup: number } | null;
}

/* The student's profile and the two consents (handoff of 2026-11-23, item 4; the designers' draft of 2026-11-24; API-CHANGES.md
   14). Every field is optional: "" (and gradYear null) is not given; origin "" is also "Prefer not to say". consent...At: when
   the current choice was made (given, withdrawn, or first left unticked); null = never answered. */
export type YearOfStudy = "y1" | "y2" | "y3" | "y4" | "tpg" | "rpg" | "other";   // y4 is "Year 4 or above"; tpg taught master's; rpg research postgraduate
export type Origin = "hk" | "cn" | "tw" | "mo" | "other";                         // where the student studied before university
export interface Profile {
  school: string; major: string; yearOfStudy: YearOfStudy | ""; gradYear: number | null; origin: Origin | "";
  consentMarketing: boolean; consentSurvey: boolean; consentMarketingAt: string | null; consentSurveyAt: string | null;
}
export interface SchoolGuess { en: string; zhHant: string; zhHans: string }
/* PUT /profile: the fields given are saved, the rest kept. The profile form sends all seven, as the draft's readProfile:
   the text of each field, gradYear "" or "2028". */
export interface ProfileUpdate {
  school?: string; major?: string; yearOfStudy?: YearOfStudy | ""; gradYear?: number | string | null; origin?: Origin | "";
  consentMarketing?: boolean; consentSurvey?: boolean;
}
export interface ProfileReply { profile: Profile }

/* 3.2 detail: everything about one lecture */
export interface Audio { url?: string | null; keptUntil?: string; expired?: boolean }
export interface Alert { t: number; kind: string; text: string }
export interface Point {
  t: number | null;          // null = a point the student added
  text: string;
  zhHant?: string;
  zhHans?: string;
  zh?: string;               // older backends send one form only
  off?: boolean;             // said in class but not on the slides
  slide?: number | null;
  mine?: boolean;
  /* The 2026-11-26 round (API-CHANGES.md 17), used when GET /home lists "notes2" in features. star: the student's own
     highlight, private (never on the shared page). edited: a point Halfold wrote whose text the student changed; orig is
     the text Halfold wrote. id: stable within its lecture; edits may name the point by it. */
  star?: boolean;
  edited?: boolean;
  orig?: string;
  id?: string;
}
export interface Section { title: string; slides?: string; start: number; end: number; points: Point[] }
export interface Slide { n: number; title: string; image?: string | null }
export interface Line { t: number; text: string }
export interface Flashcard { q: string; a: string; t?: number | null }   // t: the moment of the lecture the card is about
export interface QuizQuestion { q: string; opts: string[]; a: number; why?: string; t?: number | null }
/* A moment the student marked while recording: "important", "lost" (they did not follow), or "note": words they typed, in text. */
export type MarkKind = "important" | "lost" | "note";
export interface Mark { t: number; kind: MarkKind; text?: string }
export interface Detail {
  /* "slides": a study pack written from the slide deck alone. No transcript, alerts or times: each point has t null and
     the slide it explains, and nothing is "off". */
  kind?: "slides";
  summary?: string[];   // the lecture in 3 to 5 sentences, shown above the notes
  marks?: Mark[];       // the owner's marks from class, by time; never on the shared page
  audio?: Audio | null;
  progress?: { known: number[] };
  alerts: Alert[];
  sections: Section[];
  slides: Slide[];
  transcript: Line[];
  flashcards: Flashcard[];
  quiz: QuizQuestion[];
}

/* 3.3 GET /courses/:id/review-pack */
export interface PackHint extends Alert { lecture: string; lectureId: string }
export interface PackPoint { text: string; off: boolean; t: number | null; lecture: string; lectureId: string }
export interface PackTopic { topic: string; points: PackPoint[] }
export interface PackQuestion extends QuizQuestion { lectureId: string }
export type ReviewPack =
  | { status: "none" | "processing" }
  | { status: "ready"; hints: PackHint[]; sheet: PackTopic[]; exam: PackQuestion[] };

/* 3.4 GET /plans */
export interface Plan { id: string; name: string; priceText: string; features?: string[] }
export interface Plans { plans: Plan[]; current: string | null }

/* Replies listed in section 2 */
export interface SessionReply { token: string; user: User }
export interface LectureReply { lecture: Lecture; detail: Detail | null }
/* example: the built-in example notes ("Example notes" on the public pages), which cannot be saved to one's own lectures. */
export interface SharedReply { lecture: Lecture; course?: Course; detail: Detail; sharedBy: string; example?: boolean }
export interface ChunkReply { segments: Line[]; alerts: Alert[] }
export interface StatusReply { status: LectureStatus }
export interface CatchUpReply { points: string[] }
export interface UrlReply { url: string | null }
/* GET /search?q= (added after the migration): points in the notes of every lecture that match. With find=1 (the "find
   in notes" page, API-CHANGES.md 18) also topic titles and transcript lines, each with its kind and place; lectures: every
   lecture found, newest first, n its places (results has at most 6 of each); more: lectures were left out. */
export interface NoteHit {
  lecture: string; text: string; t: number | null;
  kind?: "note" | "topic" | "said"; section?: number; index?: number; id?: string;
  zhHans?: string; zhHant?: string; off?: boolean; mine?: boolean; star?: boolean;
}
export interface SearchReply { results: NoteHit[]; lectures?: { lecture: string; n: number }[]; more?: boolean }
/* POST /lectures/:id/ask: the answer, and the lines of the transcript it rests on (refs), to listen to again */
export interface AskReply { answer: string; refs: Line[] }
/* GET /review: every flashcard not marked as known, from every lecture with notes (lecture: its title) */
export interface ReviewCard { lectureId: string; lecture: string; index: number; q: string; a: string }
export interface ReviewReply { cards: ReviewCard[] }
export interface NewLecture { courseId: string; title: string; language: string; source: Source; autoTitle?: boolean }
export interface SettingsUpdate { name: string; classLanguage: string; zhDefault: boolean; zhScript?: ZhScript }
export interface ProgressUpdate { known: number[]; quizScore: number | null }
/* Editing notes (INTEGRATION.md 2, "notes, cards, progress"; API-CHANGES.md 17). PATCH /lectures/:id/points takes one
   change at a time: the text, or with notes2 the star or the explanation (tr). With notes2 every request that names a
   point by its place also says which point it means: expect (the first 60 characters of the text the page has there) and
   the point's id, so the server refuses (409) a change that would land on another note. */
export type PointChange = { text: string } | { star: boolean } | { tr: string };
export interface PointSure { expect?: string; id?: string }
/* POST /lectures/:id/points with notes2: where the new point goes in its topic, and what it belongs to. */
export interface NewPointAt { index?: number; t?: number; slide?: number }
