/* ---------- the public prices (#/pricing) and the rules in full (#/terms) ----------
   The designer's pricingPage() and termsPage() (74-billing.js, 2026-11-26). There is no account to ask on these pages, so
   the numbers are CONFIG.PRICING (server/plans.json); inside the app they are the server's (pages/Plan.tsx). Our rules
   differ from the designer's where Halfold decided so: everyone pays first (money added beforehand, no card on file,
   nothing charged after a month ends), and a classmate's code gives recording time, not money. */
import { CONFIG } from "../config";
import { loc, t } from "../i18n";
import { PubShell } from "../ui/Shell";
import { DocPage } from "./Doc";
import { PricingCards } from "./Plan";

const QA = [["Why is there a ceiling?", "So that a heavy month cannot surprise you. Once a month reaches the ceiling, the rest of that month's recording costs nothing more."],
  ["What happens in the holidays?", "Nothing. There is no monthly fee, so a month with no recording costs nothing, and a semester pass ends by itself."],
  ["Is there anything to cancel?", "No. Nothing renews by itself, and you can turn pay as you go off whenever you like."],
  ["How do I pay?", "You add money first, by bank card, Alipay or WeChat Pay, and recording draws on it. The semester pass is one payment. Nothing is charged later."],
  ["What if the teacher already gives out notes?", "Then start there: a study pack from the slide deck is free. Recording adds what was said out loud and never written down."]];
const Rules = () => <p style={{ marginTop: 22 }}><a className="text" href="#/terms">{t("How free time and paying work, in full →")}</a></p>;

export function Pricing() { const P = CONFIG.PRICING, cap = P.currency + P.monthlyCap;
  return <PubShell><div className="wrap page"><span className="meta" data-notr="">Recording plans</span><h1 style={{ maxWidth: "17em" }}>{loc("Free to start. Never more than " + cap + " a month.", "免費開始。一個月最多 " + cap + "。")}</h1>
    <p className="lede">{t("Studying from the slides is free. Recording is free every week, and beyond that you pay only in the months you record.")}</p>
    <PricingCards where="pub" />
    <div className="section narrow faq" style={{ marginLeft: 0 }}>{QA.map(([q, a], i) => <details key={q} open={i === 0}><summary>{t(q)}</summary><p>{t(a)}</p></details>)}<Rules /></div></div></PubShell>; }

const L = (xs: string[]) => xs.map(x => t(x));
export const Terms = () => <DocPage meta="Halfold rules" title="How free time and paying work" lead="The rules in full, in plain words. Prices are on the pricing page and in your account." after={<p className="section"><a className="text" href="#/pricing">{t("See the prices →")}</a></p>} sections={[
  ["What is always free", L(["Study packs made from slide decks: explanations, key points, flashcards and a quiz.", "Reading the notes that classmates share with you.",
    "A set amount of recording every week. Your account shows how much. Time you do not use is not carried into the next week.",
    "Recording a course for your class. When enough classmates have read the notes you share for a course while signed in to Halfold, recording that course stops using your free time until the semester ends."])],
  ["Pay as you go", L(["Your free time each week is used first. Beyond it you pay for the hours you record, at the hourly price shown in your account.",
    "Every calendar month has a ceiling. After a month reaches it, the rest of that month's recording costs nothing more.",
    "You pay first: you add money to your balance, by bank card, Alipay or WeChat Pay, and recording draws on it. No card is kept, and nothing is charged after the month ends.",
    "When the balance runs out, recording beyond your free time waits until you add more. A class that is already recording is finished in full; the extra minutes come out of the next week's free time.",
    "Money you added and did not use is returned if you ask.",
    "A month with no recording costs nothing. There is no monthly fee and nothing renews by itself.",
    "You can turn pay as you go off at any time. Your balance stays for when you turn it on again."])],
  ["Semester pass", L(["One payment covers every class until the last day of the semester, which is shown before you pay.", "It ends by itself. Nothing renews.",
    "If you ask within 7 days of paying and have recorded less than 3 hours with it, the payment is returned."])],
  ["What counts as recording time", L(["The length of the audio or video your notes are made from: live recording, uploaded files and video links.", "A lecture whose notes could not be written does not count.",
    "Slide packs, reading, flashcards, quizzes and questions do not count.", "If a class runs past your free time, it is still finished in full. The extra minutes come out of the next week's free time.",
    "Paid plans cover a full timetable each week; the number of hours is shown in your account. An account is for one person."])],
  ["Recording and sharing", L(["Some courses and lecturers do not allow recording. Check the rules for your class and ask if you are not sure.", "Shared notes can be read by anyone who has the link. The recording itself is never shared.",
    "Slides belong to the lecturer or the university. Share notes with classmates on the same course, not in public.", "If a lecturer or a university asks for shared material to be taken down, it is taken down."])],
  ["What you told us and what you agreed to", L(["Your university, subject and year are used to put you with classmates on the same courses.",
    "Messages about jobs, further study and student offers go only to people who ticked that box. Halfold sends them itself. The companies do not receive your name or how to reach you.",
    "Paid surveys are offered only to people who ticked that box.", "You can untick either box in Settings at any time."])],
  ["Promo codes", L(["A promo code adds recording time to a new account, once.", "Time from a code is used after the week's free time, and it is not reset on Monday.",
    "The classmate whose code it is gets recording time too, once your first recorded lecture has its notes. Nobody is paid money for it."])],
  ["Changes", "Prices and free time can change from a new month or a new semester. A change never applies to a month or a semester you have already paid for."]
]} />;
