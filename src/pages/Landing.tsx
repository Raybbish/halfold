/* ---------- landing ----------
   The Studio design of 2026-11-25 (landing() in its 40-ui-a.js): the hero with the drawing, a sample of one slide and
   what was said about it (notes, a flashcard, a quiz question, tried in place), the ways to get a class in, and the
   first questions. The headline stays in English in every interface language, as in the design. The drawing is a file of
   its own (src/assets/hero.webp, served from /assets/ like the script and the styles), not written into the page. Prices are not on this page: the pricing model is not settled. */
import { useState } from "react";
import { exHref, nf } from "../state/app";
import { t } from "../i18n";
import { PubShell } from "../ui/Shell";
import hero from "../assets/hero.webp";   // a file of its own in dist/assets, with a hash in its name

type Mode = "note" | "card" | "quiz";
function QuizSample() {
  const [pick, setPick] = useState<boolean | null>(null);
  return <><span className="samplestamp">{t("Quick quiz · choose one")}</span><h3>{t("Comparing university with going straight to work, what belongs in the opportunity cost of university?")}</h3>
    <div className="sampleanswers"><button type="button" aria-pressed={pick === false} onClick={() => setPick(false)}>{t("Tuition only")}</button><button type="button" aria-pressed={pick === true} onClick={() => setPick(true)}>{t("Tuition and the salary given up")}</button></div>
    <p id="choice-feedback" role="status">{pick === null ? "" : t(pick ? "Correct. The salary never left your account, but it is still a cost of this choice." : "One thing is missing. Think about what you would have earned by working.")}</p></>;
}
function Sample() {
  const [mode, setMode] = useState<Mode>("note");
  const b = (m: Mode, label: string) => <button type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{t(label)}</button>;
  return <div><div className="samplemodes" role="group" aria-label={t("Sample views")}>{b("note", "Lecture notes")}{b("card", "Flashcard")}{b("quiz", "Quiz")}</div>
    <div id="sample-content" className="samplecontent" aria-live="polite">
      {mode === "card" ? <><span className="samplestamp">{t("Review card · Opportunity cost")}</span><h3>{t("What kind of cost is the salary you give up to study?")}</h3><details><summary>{t("Show the answer")}</summary><p>{t("An implicit cost. No money leaves your account, but the income you gave up is still part of the opportunity cost of university.")}</p></details></>
        : mode === "quiz" ? <QuizSample />
        : <><span className="samplestamp"><span data-notr="">{"06:48　"}</span>{t("The lecturer's example")}</span><blockquote lang="en" data-notr="">“A year at university costs the tuition plus the salary you didn’t earn.”</blockquote><p>{t("A year of university costs more than the fees. It also costs the pay you gave up that year.")}</p></>}
    </div></div>;
}

export function Landing() {
  const ex = exHref(), slides = () => { nf.mode = "slides"; nf.err = ""; };
  const sample = ex ? <a href={ex}>{t("Read a sample lecture →")}</a> : null;
  return <PubShell jump>
    <section className="hero"><div className="wrap"><div>
      <h1 lang="en" data-notr="">Catch what<br />the slides <em>miss.</em></h1>
      <p className="lead">{t("Record a university lecture and Halfold puts the examples the lecturer said, and the slides never wrote down, back beside the right slide. After class, tap a timestamp to check the exact words, or flip a few flashcards to see how much stuck.")}</p>
      <div className="row"><a className="btn" data-act="start" href="#/new">{t("Start a class ↗")}</a>{sample}</div>
      <p className="audiences">{t("English · Mandarin · Cantonese · classes that mix them")}</p></div>
      {ex ? <a className="artframe" href={ex} aria-label={t("Open the ECON 1001 sample lecture")}><img width="1220" height="813" alt="" src={hero} /><span className="artlabel" data-notr="">{"ECON 1001　/　WEEK 09"}</span></a>
        : <div className="artframe"><img width="1220" height="813" alt="" src={hero} /><span className="artlabel" data-notr="">{"ECON 1001　/　WEEK 09"}</span></div>}
    </div></section>
    <section className="lessonlab" aria-labelledby="preview-heading"><div className="wrap">
      <div className="sectionhead"><div><p className="caption" data-notr="">{"ECON 1001　/　WEEK 09"}</p><h2 id="preview-heading">{t("One slide. What else was said in class?")}</h2></div>{ex ? <a href={ex} className="text">{t("Read the full notes ↗")}</a> : null}</div>
      <div className="lessonspread">
        <article className="minislide"><p className="caption"><span>{t("Lecture slide")}</span> <span data-notr="">04 / 27</span></p><h3 lang="en" data-notr="">Opportunity cost</h3><ul lang="en" data-notr=""><li>Definition</li><li>Explicit and implicit costs</li><li>Sunk costs</li></ul></article>
        <Sample />
      </div></div></section>
    <section className="usecases" id="class-inputs" aria-labelledby="inputs-heading"><div className="wrap inputspread">
      <div><h2 id="inputs-heading">{t("This class:")}<br /> {t("what do you have?")}</h2><p>{t("In the room, in an online class, or with material you only got afterwards. Start from whatever is in your hands.")}</p></div>
      <dl><div><dt>{t("The class is happening now")}</dt><dd>{t("Record with the microphone in the room. For an online class, a computer can record the sound of the browser tab.")}</dd></div>
        <div><dt>{t("You already have a recording or a replay")}</dt><dd>{t("Upload audio or video, or paste a public replay link. If you have the slide PDF, add it too.")}</dd></div>
        <div><dt>{t("You only have the lecturer's slides")}</dt><dd>{t("Key points, flashcards and a quiz from the PDF. A slide pack does not use recording time.")} <a className="text" data-act="land-slides" href="#/new" onClick={slides}>{t("Start from the slides →")}</a></dd></div></dl>
    </div></section>
    <section className="frequent" aria-labelledby="faq-heading"><div className="wrap inputspread">
      <div><h2 id="faq-heading">{t("First time here?")}<br /> {t("You may be wondering")}</h2></div><div>
        <details open><summary>{t("My lecturer mixes English with Cantonese. Does it work?")}</summary><p>{t("Choose the language of the class: English, Mandarin, Cantonese, or English mixed with either. When you read notes in English, you can turn on explanations in Simplified or Traditional Chinese.")}</p></details>
        <details><summary>{t("Can classmates who open my link hear the recording?")}</summary><p>{t("Classmates can read the notes and the transcript, flip the flashcards and take the quiz without signing in. The link never shares the recording. Before class, get permission to record if your course requires it.")}</p></details>
        <details><summary>{t("Can I change the notes Halfold writes?")}</summary><p>{t("Yes, they are yours. Turn on Edit notes to correct a note, delete it, or add your own. Each note keeps its timestamp, so you can always go back to the lecturer's own words.")}</p></details>
        <details><summary>{t("The lecturer already hands out notes. Why record?")}</summary><p>{t("Then start there: a study pack from the slide deck does not use your recording time. Recording adds what was said out loud and never written down: the worked examples, the hints about the exam, the date that moved.")}</p></details>
      </div></div></section>
    <section className="endline"><div className="wrap"><h2>{t("Start with your next class.")}</h2><div className="row"><a className="btn" href="#/new">{t("Start a class ↗")}</a>{sample}</div></div></section>
  </PubShell>;
}
