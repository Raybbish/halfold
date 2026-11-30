// The public Help and Privacy pages, the landing page's top bar, footer and sentences, and Help on signed-in pages.
// In the Studio design of 2026-11-25 Help and Privacy are questions that open (.faq details, only the first one open), so
// their text is read with textContent, closed sections included; the top bar is .hd .nav, the footer footer.ft (Help,
// Privacy), and signed-in pages have no sidebar: Help is in their footer. Build, sample mode (the pages are the same in both
// modes). Written like tests/failed-reason.js.
const { chromium, ORIGIN, setConfig } = require('./harness');
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`); };

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const errs = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await setConfig(ctx, { USE_MOCK: true });
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
  const text = sel => page.locator(sel).first().innerText().catch(() => '');
  const count = sel => page.locator(sel).count();
  // A Help or Privacy page as text, closed sections included: one line per heading, lead, question and paragraph or item.
  const doc = pg => pg.evaluate(() => [...document.querySelectorAll('#main h1, #main .lede, #main .faq summary, #main .faq details > p, #main .faq li')].map(e => e.textContent.replace(/\s+/g, ' ').trim()).join('\n'));

  // signed out
  await page.goto(ORIGIN + '/#/help'); await page.waitForTimeout(400);
  const helpH1 = await text('#main h1'), helpUrl = page.url();
  await page.goto(ORIGIN + '/#/privacy'); await page.waitForTimeout(400);
  const privacyH1 = await text('#main h1'), url = page.url(), privacy = await doc(page);
  check('#/help and #/privacy open without signing in', helpH1 === 'Help' && privacyH1 === 'Privacy' && !url.includes('signin') && !helpUrl.includes('signin'), { helpH1, privacyH1, url, helpUrl });

  await page.goto(ORIGIN + '/#/'); await page.waitForTimeout(400);
  const navHelp = await count('.hd .nav a[href="#/help"]') > 0, footHelp = await count('footer.ft a[href="#/help"]') > 0, footPrivacy = await count('footer.ft a[href="#/privacy"]') > 0;
  const landing = await page.evaluate(() => document.getElementById('app').textContent.replace(/\s+/g, ' '));
  check('the landing page has Help in the top bar and Help and Privacy in the footer', navHelp && footHelp && footPrivacy, { navHelp, footHelp, footPrivacy });

  check('the privacy page says what kind of service handles the data and where, without naming them', ['speech-to-text service', 'in the United States', 'AI model service', 'in mainland China', 'payment service', 'email delivery service', 'cloud storage service', 'Asia-Pacific'].every(n => privacy.includes(n))
    && !['ElevenLabs', 'Deepgram', 'DeepSeek', 'Stripe', 'Resend', 'Tencent', 'Cloudflare', 'R2'].some(n => privacy.includes(n)), privacy.slice(0, 200));
  check('the privacy page says where the server is and marks the contact email still to be decided', privacy.includes('[Contact email: to be decided]') && !privacy.includes('[Where the server is') && privacy.includes('The Halfold server is at a cloud provider in Singapore.'));

  await page.goto(ORIGIN + '/#/help'); await page.waitForTimeout(400);
  const shortcuts = await page.evaluate(() => { const d = [...document.querySelectorAll('#main .faq details')].find(x => x.querySelector('summary').textContent.trim() === 'Keyboard shortcuts');
    return d ? [...d.children].filter(e => e.tagName !== 'SUMMARY').map(e => e.textContent).join(' ') : ''; });
  const keys = [...new Set((shortcuts.toLowerCase().match(/\b(arrows?|space|number keys?|enter|escape|esc|shift|ctrl|control|cmd|alt|tab|delete|backspace)\b/g) || []).map(k => k.replace(/s$/, '').replace(/^esc$/, 'escape').replace(/^number key$/, 'number')))];
  const known = ['arrow', 'space', 'number', 'enter', 'escape'];   // onLectureKey (arrows, space, 1 to 9, Enter) and the Escape listener in main.tsx
  check('help lists only keyboard keys this app has', keys.length >= 4 && keys.every(k => known.includes(k)), { keys, shortcuts });
  const help = await doc(page), sentences = help.split(/(?<=\.)\s+|\n+/);
  const ownCards = sentences.filter(x => /own cards|turn any note/i.test(x)), courseSearch = sentences.filter(x => /search/i.test(x) && /\bCourses\b/.test(x));
  check('help does not mention writing your own cards, and says the search box is on Home only (#/courses has none)', !ownCards.length && !courseSearch.length && sentences.some(x => /^On Home, the search box/.test(x)), { ownCards, courseSearch });
  // The Studio design labels such a note "Said in class, not on the slides" (src/pages/lecture/parts.tsx); the old tag "Not on slides" is gone.
  check('help names the label the notes use, "Said in class, not on the slides", not the old tag "Not on slides" or "Halfolds"', help.includes('Said in class, not on the slides') && !help.includes('Not on slides') && !/Halfolds?:/.test(help), sentences.filter(x => /slides/i.test(x)));

  // The Studio design's landing has no "Works in the browser ... Nothing to install." line any more: its lead says what a timestamp does.
  check('landing (Studio design): the lead says a timestamp takes you to the exact words, the classes it works for, and no Canvas or Hong Kong only claim',
    landing.includes('After class, tap a timestamp to check the exact words') && landing.includes('English · Mandarin · Cantonese · classes that mix them') && !/Canvas|Hong Kong/.test(landing), landing.match(/Canvas|Hong Kong/));

  // signed in
  await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'x'); await page.click('form.auth button.btn'); await page.waitForSelector('.nav a[href="#/review"]');
  const signedHelp = { foot: await count('footer.ft a[href="#/help"]'), privacy: await count('footer.ft a[href="#/privacy"]'), side: await count('.side') };
  await page.click('footer.ft a[href="#/help"]'); await page.waitForTimeout(300);
  signedHelp.h1 = await text('#main h1'); signedHelp.back = await text('#main .section a.text');
  check('signed in (no sidebar any more), Help and Privacy are in the footer, and Help leads back to my lectures', signedHelp.foot === 1 && signedHelp.privacy === 1 && signedHelp.side === 0 && signedHelp.h1 === 'Help' && signedHelp.back === 'Back to my lectures →', signedHelp);

  // translation: no visible run of three English words outside data-notr
  const untranslated = [];
  for (const lang of ['zh-Hant', 'zh-Hans']) {
    await page.evaluate(l => window.__sidenote.setLang(l), lang);
    for (const h of ['#/help', '#/privacy', '#/']) {
      await page.goto(ORIGIN + '/' + h); await page.waitForTimeout(300);
      // The whole page, closed sections included (the sample slide, the quote and the headline are data-notr: they stand for lecture content, or stay in English as in the design).
      const left = await page.evaluate(() => { const out = [], w = document.createTreeWalker(document.getElementById('app'), NodeFilter.SHOW_TEXT);
        while (w.nextNode()) { const n = w.currentNode, p = n.parentElement; if (!p || p.closest('[data-notr],script,style')) continue; const v = n.nodeValue.trim(); if (/[A-Za-z]{3,}\s+[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(v)) out.push(v.slice(0, 70)); } return out; });
      if (left.length) untranslated.push(lang + ' ' + h + ': ' + left.join(' | '));
    }
  }
  check('both pages are fully translated in 繁體 and 简体', untranslated.length === 0, untranslated);

  /* With the backend's CONTACT_EMAIL set: the address, as a mail link, instead of the placeholder. */
  { const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } }); await setConfig(c2, { USE_MOCK: true, CONTACT_EMAIL: 'support@halfold.app' });
    const p2 = await c2.newPage(); p2.on('pageerror', e => errs.push(e.message)); await p2.goto(ORIGIN + '/#/privacy'); await p2.waitForSelector('h1');
    const mail = { href: await p2.locator('a[href^="mailto:"]').getAttribute('href').catch(() => null), body: await doc(p2) };
    check('with CONTACT_EMAIL set, the privacy page gives the address as a mail link and no placeholder', mail.href === 'mailto:support@halfold.app' && mail.body.includes('support@halfold.app') && !mail.body.includes('[Contact email'), mail.href);
    await c2.close(); }

  check('no page errors', errs.length === 0, errs);
  await browser.close();
  console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed`);
})().catch(e => { console.error('SCRIPT ERROR', String(e.message).slice(0, 1200)); process.exit(1); });
