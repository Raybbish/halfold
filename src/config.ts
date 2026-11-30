/* =====================================================================
   CONFIG
   Defaults are below. Anything set on window.SIDENOTE_CONFIG before the app
   starts (in index.html, or by a test with page.addInitScript) overrides
   them, so USE_MOCK, API_BASE and the rest change without a rebuild.
   For the backend developer: set USE_MOCK = false and API_BASE to your server.
   See reference/INTEGRATION.md for the endpoint list and data shapes.
   ===================================================================== */
export interface Config {
  USE_MOCK: boolean;
  API_BASE: string;
  CHUNK_SECONDS: number;
  AUDIO_KBPS: number;
  POLL_MS: number;
  MAX_UPLOAD_MB: number;
  EXAMPLE_SHARE_ID: string | null;
  SHARE_AUDIO: boolean;
  SIGN_IN: "invite" | "email";
  CONTACT_EMAIL: string | null;
  SCHOOLS: string[];
  PRICING: Pricing;
}
/* The prices on the public pricing page (#/pricing), which has no account to ask. Inside the app every number comes from
   the server in GET /home billing (pages/Plan.tsx). The defaults are server/plans.json as it is on 2026-11-29. */
export interface Pricing { currency: string; ratePerHour: number; monthlyCap: number; termPrice: number; freeWeeklyHours: number; paidWeeklyHours: number; classReaders: number; promoBonusHours: number }

declare global {
  interface Window { SIDENOTE_CONFIG?: Partial<Config> }
}

const DEFAULTS: Config = {
  USE_MOCK: true,          // false = talk to the real backend
  API_BASE: "/api",        // prefix for every request
  CHUNK_SECONDS: 15,       // how often recorded audio is sent while recording
  AUDIO_KBPS: 32,          // recording bitrate. 32 kbps is plenty for speech: a 90 minute lecture is about 22 MB
  POLL_MS: 3000,           // how often to ask whether notes are ready
  MAX_UPLOAD_MB: 500,
  EXAMPLE_SHARE_ID: "econ-w9", // the shared lecture behind "Example notes" on the public pages. null hides those links
  SHARE_AUDIO: false,      // true = classmates with a share link can also play the recording
  SIGN_IN: "invite",       // "email" = a 6-digit code sent to the student's email, and an invite code the first time (the backend sets it)
  CONTACT_EMAIL: null,     // where students write, on the Privacy page (the backend sets it from its CONTACT_EMAIL); null = "to be decided"
  /* Suggestions under University on the profile form; any text is accepted, and the school the email address points to
     comes first. The designers' draft lists Hong Kong; Halfold is for every Chinese-speaking student, so Macau, Taiwan,
     the mainland and a few schools abroad are added. */
  SCHOOLS: ["HKUST", "HKU", "CUHK", "PolyU", "CityU", "HKBU", "Lingnan", "EdUHK", "HKMU", "HKSYU", "HSUHK",
    "UM (Macau)", "MUST (Macau)", "NTU (Taiwan)", "NTHU", "NYCU", "NCKU", "NCCU",
    "Peking University", "Tsinghua University", "Fudan University", "Shanghai Jiao Tong University", "Zhejiang University", "Sun Yat-sen University", "CUHK-Shenzhen",
    "NUS", "NTU (Singapore)", "UCL", "Imperial College London", "University of Toronto", "UBC", "University of Melbourne", "University of Sydney"],
  PRICING: { currency: "HK$", ratePerHour: 4, monthlyCap: 118, termPrice: 398, freeWeeklyHours: 1.5, paidWeeklyHours: 15, classReaders: 5, promoBonusHours: 3 }
};

export const CONFIG: Config = { ...DEFAULTS, ...(window.SIDENOTE_CONFIG || {}) };
