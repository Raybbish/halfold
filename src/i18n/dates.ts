/* Dates and lengths as the server sends them ("Tue 10 Nov", "Today", "Yesterday", or a plain 2026-11-10; a length in
   seconds), shown in the reader's language: 11月10日 週二, 今天, 昨天, 90 分鐘 (the Studio design's dateText, durText,
   weekText). Anything else is shown as it came. */
import { LANG, loc } from "./index";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], DOW: Record<string, string> = { Mon: "一", Tue: "二", Wed: "三", Thu: "四", Fri: "五", Sat: "六", Sun: "日" };
export function dateText(v: string | null | undefined): string {
  const s = String(v || ""); if (!s) return s;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) { const d = new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
    return LANG === "en" ? d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "") : (d.getUTCMonth() + 1) + "月" + d.getUTCDate() + "日 " + loc("", "週" + "日一二三四五六"[d.getUTCDay()]); }
  if (LANG === "en") return s;
  if (/^today$/i.test(s)) return "今天"; if (/^yesterday$/i.test(s)) return "昨天";
  const m = s.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,? (\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*/); if (!m) return s;
  return (MONTHS.indexOf(m[3]) + 1) + "月" + m[2] + "日 " + loc("", "週" + DOW[m[1]]);
}
/* Under a minute in seconds, else in whole minutes. */
export const durText = (t: number | null | undefined) => { if (!t) return ""; const n = t < 60 ? Math.max(1, Math.round(t)) : Math.round(t / 60); return t < 60 ? loc(n + " s", n + " 秒") : loc(n + " min", n + " 分鐘"); };
export const weekText = (w: number | string) => loc("Week " + w, "第 " + w + " 週");
