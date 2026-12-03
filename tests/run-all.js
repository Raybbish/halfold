// One command for every check:  npm test   (or: node tests/run-all.js [--no-build] [--only=real5,zhcheck] [--no-shots])
//   1. builds the app (npm run build: tsc --noEmit and vite build) unless --no-build
//   2. the check scripts, all on the build: real5.js, zhscript.js, real3.js, zhcheck.js, upload.js, backend-text.js, courses.js,
//      slides-later.js, search.js, sharing.js, signin.js, course-picker.js, failed-reason.js, brand.js, zh-hans.js and
//      background-notes.js, stuck-lecture.js, quick-record.js, lecture-page.js, live-meta.js, help-privacy.js, kept.js, limits.js, billing.js, formulas.js, review-pack.js,
//      retest.js, marks.js, ask.js, review.js, notes-edit.js and find.js
//      (counts in EXPECT below)
//   3. overflow5.js (no sideways scrolling at 9 widths, English and Chinese) and printcheck.js (print view, the controls for
//      editing notes included)
//   4. shots5.js on the build (animations off): it only has to finish without console or page errors; the screenshots are kept
//      for looking at and are no longer compared with reference/sidenote.html (the product was renamed Halfnote)
// Output (screenshots, logs) goes to tests/output/.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..'), OUT = path.join(__dirname, 'output');
const flag = n => process.argv.includes('--' + n);
const opt = n => { const a = process.argv.find(x => x.startsWith('--' + n + '=')); return a && a.split('=')[1]; };
const TARGET = 'dist';
const ONLY = opt('only') ? opt('only').split(',') : null;
const want = n => !ONLY || ONLY.includes(n);
const EXPECT = { real5: 65, zhscript: 17, real3: 11, zhcheck: 10, upload: 27, 'backend-text': 15, courses: 18, 'slides-later': 17, search: 20, sharing: 7, signin: 15, 'course-picker': 9, 'failed-reason': 7, brand: 19, 'zh-hans': 22, 'background-notes': 16, 'stuck-lecture': 19, 'quick-record': 19, 'lecture-page': 21, 'live-meta': 11, 'help-privacy': 12, kept: 9, limits: 19, formulas: 7, 'review-pack': 7, marks: 17, ask: 18, review: 23 };
const SCRIPTS = ['real5', 'zhscript', 'real3', 'zhcheck', 'upload', 'backend-text', 'courses', 'slides-later', 'search', 'sharing', 'signin', 'course-picker', 'failed-reason', 'brand', 'zh-hans', 'background-notes', 'stuck-lecture', 'quick-record', 'lecture-page', 'live-meta', 'help-privacy', 'kept', 'limits', 'formulas', 'review-pack', 'marks', 'ask', 'review'];
EXPECT['slides-pack'] = 20; SCRIPTS.push('slides-pack');   // study packs made from the slides alone (slides-pack.js)

// The retest of 2026-11-23 (retest.js), on a line of its own.
EXPECT.retest = 18; SCRIPTS.push('retest');
// billing.js (the plan page, paying, promo codes, #/r/CODE, #/pricing and #/terms: the billing pages of 2026-11-26).
EXPECT.billing = 41; SCRIPTS.splice(SCRIPTS.indexOf('limits') + 1, 0, 'billing');
// notes-edit.js (editing notes in place with notes2) and find.js (Find in your notes): the designer's round of 2026-11-26.
EXPECT['notes-edit'] = 48; EXPECT.find = 29; SCRIPTS.push('notes-edit', 'find');
// key-points.js: the rest of that round, added 2026-12-02 (My key points, quiz misses into flashcards, Copy the notes).
EXPECT['key-points'] = 26; SCRIPTS.push('key-points');
// profile.js (the profile and consents asked once after signing in, and in Settings), added on its own lines.
EXPECT.profile = 18; SCRIPTS.splice(SCRIPTS.indexOf('signin') + 1, 0, 'profile');

function run(script, target, extraEnv = {}) {
  const cwd = path.join(OUT, target); fs.mkdirSync(cwd, { recursive: true });
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(__dirname, script), '--target=' + target], { cwd, env: { ...process.env, ...extraEnv }, encoding: 'utf8', maxBuffer: 1 << 26 });
  const out = (r.stdout || '') + (r.stderr || '');
  fs.writeFileSync(path.join(cwd, script.replace('.js', '.log')), out);
  return { out, code: r.status, secs: Math.round((Date.now() - t0) / 1000) };
}

(async () => {
  const summary = []; let ok = true;
  const line = (name, pass, detail) => { summary.push(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!pass) ok = false; };

  if (!flag('no-build')) {
    console.log('> npm run build');
    const b = spawnSync('npm', ['run', 'build'], { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32' });
    const text = (b.stdout || '') + (b.stderr || ''); process.stdout.write(text);
    line('build (tsc --noEmit, vite build)', b.status === 0 && !/warn/i.test(text), b.status === 0 ? (/warn/i.test(text) ? 'warnings in the build output' : 'no errors, no warnings') : 'build failed');
    if (b.status !== 0) { console.log(summary.join('\n')); process.exit(1); }
  }

  for (const s of SCRIPTS) {
    if (!want(s)) continue;
    console.log(`> ${s}.js (${TARGET})`);
    const r = run(s + '.js', TARGET);
    const m = /(\d+) of (\d+) checks passed/.exec(r.out);
    const fails = r.out.split('\n').filter(l => l.startsWith('FAIL') || l.startsWith('SCRIPT ERROR'));
    fails.forEach(f => console.log('   ' + f.slice(0, 400)));
    const pass = m && m[1] === m[2] && +m[2] === EXPECT[s] && r.code === 0;
    line(`${s}.js`, pass, (m ? `${m[1]} of ${m[2]} checks passed (expected ${EXPECT[s]})` : 'no result line') + ` in ${r.secs}s`);
  }

  if (want('overflow5')) {
    console.log(`> overflow5.js (${TARGET})`); const r = run('overflow5.js', TARGET);
    const pass = /no sideways scrolling at/.test(r.out) && /\nno page errors/.test(r.out) && r.code === 0;
    if (!pass) console.log(r.out);
    line('overflow5.js: no sideways scrolling, 9 widths x 3 languages', pass, pass ? '' : 'see tests/output/' + TARGET + '/overflow5.log');
  }
  if (want('printcheck')) {
    console.log(`> printcheck.js (${TARGET})`); const r = run('printcheck.js', TARGET);
    const m = /print view of the notes page -> (.*) \| main padding: (.*)/.exec(r.out);
    const pass = !!m && !/shown/.test(m[1]) && m[2].trim() === '0px' && r.code === 0;
    line('printcheck.js: nav, player, tabs, buttons and the controls for editing notes hidden in print', pass, m ? m[1] + ' | main padding ' + m[2].trim() : r.out.slice(0, 300));
  }

  // The shots5.js walk at its own sizes (390 and 1280 px), then with the phone at 375 px as the acceptance asks. The
  // screenshots are kept in tests/output/dist/shots5-390 and shots5-375 for looking at; they are not compared with anything.
  if (want('shots') && !flag('no-shots')) for (const phone of ['390', '375']) {
    const tag = 'shots5-' + phone;   // shots5.js writes to shots5/; each width's set is kept under its own name
    console.log(`> shots5.js (dist, phone ${phone} px, animations off)`);
    const dir = path.join(OUT, 'dist', 'shots5'), keep = path.join(OUT, 'dist', tag); fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(keep, { recursive: true, force: true });
    const r = run('shots5.js', 'dist', { SIDENOTE_STABLE: '1', ...(phone === '375' ? { SIDENOTE_PHONE_WIDTH: '375' } : {}) });
    if (fs.existsSync(dir)) fs.renameSync(dir, keep);
    line(`shots5.js (phone ${phone} px): no console or page errors`, /no console\/page errors/.test(r.out) && r.code === 0, /no console\/page errors/.test(r.out) ? '' : r.out.slice(0, 600));
  }

  console.log('\n' + summary.join('\n'));
  process.exit(ok ? 0 : 1);
})();
