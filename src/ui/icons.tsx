/* The logo: Hal and the word "halfold". The Studio design of 2026-11-25 has no mascot anywhere else (loaders, empty
   states and dialogs say it in words), and its own black and orange wordmark is not used: the logo stays ours. */

export type Mood = "plain" | "smile" | "wow" | "sad";
/* Hal: the original sticky note with eyes and a folded corner (the drawing Sidenote's mascot had; the user chose it over
   the half note and the split note). The mouth shows the mood; the logo uses the plain face. */
export function Hal({ size = 28, mood = "plain", color = "#FFD93B" }: { size?: number; mood?: Mood; color?: string }) {
  const ink = "#16233B";
  const mouth = mood === "smile" ? <path d="M12.5 18.5q3.5 3 7 0" fill="none" stroke={ink} strokeWidth="1.8" strokeLinecap="round" /> : mood === "wow" ? <ellipse cx="16" cy="20" rx="2" ry="2.4" fill={ink} /> : mood === "sad" ? <path d="M12.5 20.5q3.5 -3 7 0" fill="none" stroke={ink} strokeWidth="1.8" strokeLinecap="round" /> : null;
  return <svg className="sid" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true"><path d="M3 3h26v17l-9 9H3z" fill={color} stroke={ink} strokeWidth="2" strokeLinejoin="round" /><path d="M29 20h-9v9" fill="#fff" fillOpacity=".55" stroke={ink} strokeWidth="2" strokeLinejoin="round" /><circle className="eye" cx="11.5" cy="13" r="2.1" fill={ink} /><circle className="eye" cx="20.5" cy="13" r="2.1" fill={ink} />{mouth}</svg>;
}
/* In the top bar, where the Studio design has its wordmark (.brand). On the narrowest phones (under 380px) only Hal shows, so
   the navigation fits beside it. */
export const Logo = ({ href, label }: { href: string; label: string }) => <a className="brand logo" href={href} aria-label={label} data-notr=""><Hal size={30} /><span className="word">halfold</span></a>;
