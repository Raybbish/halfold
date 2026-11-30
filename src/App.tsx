/* Picks the page for the current route: render() from sidenote.html. It runs again on every bump(). */
import { Fragment, useLayoutEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CONFIG } from "./config";
import { getGeneration } from "./lib/bus";
import { R, S, course, lecture, view } from "./state/app";
import { PUBLIC, route } from "./state/router";
import { t } from "./i18n";
import { useStore } from "./ui/useStore";
import { Shell, PubShell, Skeleton, Problem } from "./ui/Shell";
import { Overlay } from "./ui/Overlay";
import { Landing } from "./pages/Landing";
import { SignIn } from "./pages/SignIn";
import { Home, Courses } from "./pages/Home";
import { Course } from "./pages/Course";
import { Settings } from "./pages/Settings";
import { ReviewPack } from "./pages/ReviewPack";
import { Review } from "./pages/Review";
import { LecturePage } from "./pages/Lecture";
import { Shared } from "./pages/Shared";
import { NewLecture } from "./pages/NewLecture";
import { Live } from "./pages/Live";
import { Help } from "./pages/Help";
import { Privacy } from "./pages/Privacy";
import { Welcome } from "./pages/Profile";
import { Find } from "./pages/Find";
import { PlanPage } from "./pages/Plan";
import { Pricing, Terms } from "./pages/Pricing";

function page(a: string, b: string): ReactNode {
  return a === "home" ? <Home /> : a === "course" ? <Course id={b} /> : a === "courses" ? <Courses />
    : a === "lecture" ? <LecturePage id={b} /> : a === "s" ? <Shared id={b} /> : a === "new" ? <NewLecture />
    : a === "live" ? <Live /> : a === "pack" ? <ReviewPack id={b} /> : a === "review" ? <Review /> : a === "find" ? <Find scope={b} /> : a === "settings" ? <Settings />
    : a === "help" ? <Help /> : a === "privacy" ? <Privacy /> : a === "plan" ? <PlanPage /> : a === "pricing" ? <Pricing /> : a === "terms" ? <Terms /> : a === "signin" ? <SignIn /> : a === "welcome" ? <Welcome /> : a === "" ? <Landing /> : <Shell active=""><Problem title="Page not found" text="That address does not match anything in Halfold." /></Shell>;
}

/* The browser tab's title for each page (the Studio design's TITLES); a lecture's is its title, a course's its code. */
const TITLES: Record<string, string> = { home: "My lectures", courses: "Courses", new: "New lecture", live: "Recording", review: "Today's review", settings: "Settings", help: "Help", privacy: "Privacy", signin: "Sign in to Halfold", welcome: "Where do you study?", pack: "Exam review pack", plan: "Plan and recording time", pricing: "Pricing", terms: "How free time and paying work", find: "Find in your notes" };
export const HOME_TITLE = "Halfold · Catch what the slides miss.";
function pageTitle() { const { a, b } = R;
  const l = view.loader === null && !S.error ? (a === "lecture" ? lecture(b) : a === "s" && S.shared[b] ? S.shared[b].lecture : undefined) : undefined;
  const x = a === "" ? "" : l ? l.title : a === "course" && course(b) ? course(b)!.code : t(TITLES[a] || "");
  return x ? x + " · Halfold" : HOME_TITLE; }

/* After each draw: the tab's title, and the chosen tab kept in view when the tab row scrolls sideways (afterRender()). */
function afterRender() {
  document.title = pageTitle();
  const tabs = document.querySelector(".tabs"), on = tabs && tabs.querySelector<HTMLElement>(".on");
  if (tabs && on) tabs.scrollLeft += on.getBoundingClientRect().left - tabs.getBoundingClientRect().left - (tabs.clientWidth - on.offsetWidth) / 2;
}

export function App() {
  useStore();
  useLayoutEffect(afterRender);
  const { a, b } = R;
  let body: ReactNode = null;
  /* While loading: the signed-in frame with a skeleton, or an empty public frame with one. */
  if (view.loader === "shell") body = <Shell active=""><Skeleton /></Shell>;
  else if (view.loader === "center") body = <PubShell minimal><div className="wrap page"><Skeleton /></div></PubShell>;
  else if (view.loader === null) {
    if (S.error) {
      const card = <Problem title="That did not load" text={S.error} btn={<button className="btn" onClick={() => route()}>{t("Try again")}</button>} />;
      body = S.token && S.homeLoaded && !PUBLIC.includes(a) ? <Shell active="">{card}</Shell> : <PubShell><div className="wrap page"><div className="narrow">{card}</div></div></PubShell>;
    } else body = page(a, b);
  }
  const pill = view.loader === null && CONFIG.USE_MOCK && a !== "";
  return <>
    {/* Every bump() draws the page with new elements, as render() did with innerHTML; refresh() updates it in place. */}
    <Fragment key={getGeneration()}>{body}</Fragment>
    {pill ? <div className="mock-pill noprint">{t("Sample data")}</div> : null}
    {createPortal(t("You are offline. Recording still works and is sent when you are back online."), document.querySelector(".offline-bar")!)}
    <Overlay />
  </>;
}
