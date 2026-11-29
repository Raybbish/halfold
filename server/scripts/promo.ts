/* Campaign promo codes: a code anyone can give at sign-up (or in Settings, in the first days of an account) for
   recording time. A student's own referral code needs no command: it is made the first time they open Halfold's home.
     npm run promo -- new <code> --hours N [--until YYYY-MM-DD] [--max N]    add a code
     npm run promo -- list                                                   the codes and how often each was used */
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../src/config";
import { Store } from "../src/db";
import { normPromo } from "../src/promo";

const config = loadConfig();
fs.mkdirSync(config.dataDir, { recursive: true });
const store = new Store(path.join(config.dataDir, "sidenote.db"));
const [cmd, ...rest] = process.argv.slice(2);
const flag = (name: string) => { const i = rest.indexOf("--" + name); return i >= 0 ? rest[i + 1] : undefined; };
const usage = () => { console.log("npm run promo -- new <code> --hours N [--until YYYY-MM-DD] [--max N] | list"); process.exitCode = 1; };

if (cmd === "new" && rest[0] && !rest[0].startsWith("--")) {
  const code = normPromo(rest[0]), hours = Number(flag("hours")), until = flag("until"), max = flag("max");
  if (!code || !(hours > 0)) usage();
  else if (until !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(until)) { console.log("--until is a day: YYYY-MM-DD (the last day the code works)"); process.exitCode = 1; }
  else if (max !== undefined && !(Number.isInteger(Number(max)) && Number(max) > 0)) { console.log("--max is a whole number of uses"); process.exitCode = 1; }
  else if (store.db.prepare("SELECT 1 FROM promo_codes WHERE code = ? UNION ALL SELECT 1 FROM billing_state WHERE referral_code = ? UNION ALL SELECT 1 FROM users WHERE invite_code = ?").get(code, code, code.toLowerCase())) {
    console.log(`${code} is already a promo code, a referral code or an invite code`); process.exitCode = 1;
  } else {
    store.db.prepare("INSERT INTO promo_codes (code, seconds, until, max_uses, uses, created_at) VALUES (?, ?, ?, ?, 0, ?)")
      .run(code, Math.round(hours * 3600), until ?? null, max === undefined ? null : Number(max), new Date().toISOString());
    console.log(`${code}  ${hours} hours${until ? `  until ${until}` : ""}${max ? `  at most ${max} uses` : ""}`);
  }
} else if (cmd === "list") {
  for (const r of store.db.prepare("SELECT * FROM promo_codes ORDER BY created_at").all() as { code: string; seconds: number; until: string | null; max_uses: number | null; uses: number }[])
    console.log(`${r.code}  ${+(r.seconds / 3600).toFixed(2)} hours  used ${r.uses}${r.max_uses ? `/${r.max_uses}` : ""}  ${r.until ? "until " + r.until : "no end date"}`);
} else usage();
store.close();
