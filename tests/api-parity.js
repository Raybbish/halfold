// Sample mode: the mock api answers exactly as it did in sidenote.html (migration step 2).
// Runs the same calls on the original file and on the build and compares the JSON.
const { ORIGIN } = require('./harness');
const { execFileSync } = require('child_process');
const path = require('path');

const CALLS = async () => {
  const out = {};
  out.data = JSON.parse(JSON.stringify(DATA));
  out.getHome = await api.getHome();
  out.signIn = await api.signIn('a3f9c2', '');
  out.signInError = await api.signIn('  ', '').catch(e => 'error: ' + e.message);
  out.getLecture = await api.getLecture('econ-w9');
  out.getLectureNoNotes = await api.getLecture('econ-w8');
  out.getLectureMissing = await api.getLecture('nope').catch(e => 'error: ' + e.message);
  out.getShared = await api.getShared('econ-w9');
  out.getSharedMissing = await api.getShared('econ-w8').catch(e => 'error: ' + e.message);
  out.catchUp = await api.catchUp('x', [252, 408, 663, 860]);
  out.catchUpEmpty = await api.catchUp('x', [18]);
  out.packBefore = await api.getReviewPack('econ1001');
  out.makePack = await api.makeReviewPack('econ1001');
  out.packAfter = await api.getReviewPack('econ1001');
  out.checkout = await api.startCheckout('plus');
  out.addPoint = await api.addPoint('econ-w9', 0, 'Mine');
  out.retry = await api.retryLecture('econ-w8');
  out.finish = await api.finishLecture('econ-w7', 0);
  out.status = await api.getStatus('econ-w7');
  out.after = JSON.parse(JSON.stringify(DATA.lectures));
  return out;
};

async function run(target) {
  // Each target runs in its own process because the harness picks its target at load time.
  const code = `
    process.argv.push('--target=${target}');
    const { chromium, ORIGIN } = require(${JSON.stringify(path.join(__dirname, 'harness.js'))});
    (async () => {
      const b = await chromium.launch(); const ctx = await b.newContext(); const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(e.message));
      await page.goto(ORIGIN + '/#/'); await page.waitForFunction(() => typeof api !== 'undefined' && api && DATA && DATA.details);
      const out = await page.evaluate(${CALLS.toString()});
      out.pageErrors = errs; process.stdout.write(JSON.stringify(out)); await b.close();
    })().catch(e => { console.error(e); process.exit(1); });`;
  return JSON.parse(execFileSync(process.execPath, ['-e', code], { cwd: __dirname, maxBuffer: 1 << 26 }).toString());
}

(async () => {
  const [a, b] = [await run('legacy'), await run('dist')];
  /* Added after the migration, so not in sidenote.html: the sample student's profile (sign-up profile, 2026-11-24),
     which the sample build shows in Settings. Everything else must still match. */
  if (b.data) delete b.data.profile;
  if (b.getHome && b.getHome.user) delete b.getHome.user.profile;
  /* Also added after it: the plan and recording time (billing, the billing pages of 2026-11-26; api/mockBilling.ts). GET
     /plans is no longer asked for (the plan page reads billing), so it is not compared. */
  if (b.getHome) delete b.getHome.billing;
  /* Changed on purpose after the migration: Chinese explanations are on by default (retest of 2026-11-23, handoff item
     6), where sidenote.html had them off. Compared as sidenote.html had it; everything else in settings still counts. */
  for (const s of [b.data && b.data.settings, b.getHome && b.getHome.settings]) if (s && s.zhDefault === true) s.zhDefault = false;
  let pass = 0, total = 0;
  for (const k of Object.keys(a)) {
    total++; const ok = JSON.stringify(a[k]) === JSON.stringify(b[k]);
    if (ok) pass++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  mock ${k} matches sidenote.html` + (ok ? '' : '  -> ' + JSON.stringify({ legacy: a[k], dist: b[k] }).slice(0, 600)));
  }
  console.log(`\n${pass} of ${total} checks passed`);
  process.exitCode = pass === total ? 0 : 1;   // a failed check fails the run (CI)
})();
