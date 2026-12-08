import { checkDocsControls } from './docs-controls.mjs';
import {
  EXIT_ERROR,
  formatPlaces,
  launchChrome,
  pageUrl,
  requireChrome,
  sleep,
  sweepOptions,
  sweepWidths,
} from './docs-chrome.mjs';
import { checkFocus } from './docs-focus.mjs';
import { checkFocusOrder } from './docs-focus-order.mjs';
import { checkMenuFocus } from './docs-menu-focus.mjs';
import { noScriptNavigation } from './docs-no-script-navigation.mjs';

function probe() {
  const out = [];
  const vis = el =>
    el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const name = el => {
    const art = el.closest('article, section');
    const h = art?.querySelector('h2, h3, h4');
    const tag =
      el.className && typeof el.className === 'string'
        ? '.' + el.className.split(' ')[0]
        : el.tagName;
    return tag + ' @' + (el.closest('.hd, [id]')?.id || h?.id || '?') + (h ? '/' + h.id : '');
  };
  const need = selector => {
    const el = document.querySelector(selector);
    if (!el) out.push('MISSING ' + selector);
    return el;
  };
  const lines = el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size;
  };
  const W = innerWidth;
  if (document.documentElement.scrollWidth > W) {
    out.push('PAGE overflow ' + document.documentElement.scrollWidth);
  }
  const scrollers =
    '.code pre, .tabs, .install-pill code, .decl, .local-index ul, details[open] > .page-menu-panel';
  document.querySelectorAll(scrollers).forEach(el => {
    if (!vis(el)) return;
    if (el.scrollWidth > el.clientWidth + 1) {
      const text = JSON.stringify(el.textContent.trim().slice(0, 40));
      out.push('SCROLL ' + name(el) + ' ' + el.scrollWidth + '>' + el.clientWidth + ' ' + text);
    }
  });
  const boxes =
    '.code, .table-wrap, .demo, .null-list, .props, .callout, .rules, .topic-grid a, ' +
    '.demo-list > div, .header-bar, .summary, .cases tbody tr, .null-list li, .topic-links a, ' +
    '.api-card, .fold-more';
  document.querySelectorAll(boxes).forEach(el => {
    if (!vis(el)) return;
    if (el.scrollWidth > el.clientWidth + 1) {
      const text = JSON.stringify(el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40));
      out.push('CLIP ' + name(el) + ' ' + el.scrollWidth + '>' + el.clientWidth + ' ' + text);
    }
    const r = el.getBoundingClientRect();
    if (r.right > W + 0.5 || r.left < -0.5) {
      out.push('OFFSCREEN ' + name(el) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    }
  });
  document.querySelectorAll('.cases tbody tr:not(.group-head)').forEach(tr => {
    if (!vis(tr)) return;
    const chip = tr.querySelector('.input-chip');
    const res = tr.querySelector('.result');
    if (!chip || !res) return;
    const a = chip.getBoundingClientRect();
    const b = res.getBoundingClientRect();
    const t = tr.getBoundingClientRect();
    if (a.right > t.right - 8) out.push('CHIP-OUT ' + chip.textContent);
    if (a.top < b.bottom - 2 && a.bottom > b.top + 2 && a.right > b.left - 8) {
      out.push('CHIP-HITS-RESULT ' + chip.textContent);
    }
    if (lines(res) > 1) out.push('RESULT-WRAP ' + res.textContent);
  });
  document.querySelectorAll('.input-chip').forEach(chip => {
    if (!vis(chip)) return;
    const box = chip.closest('li, td, th, p');
    if (box && chip.getBoundingClientRect().right > box.getBoundingClientRect().right + 1) {
      out.push('CHIP-OVER ' + chip.textContent);
    }
  });
  const demoList = need('.demo-list');
  if (demoList && !demoList.querySelector(':scope > div')) out.push('MISSING .demo-list > div');
  document.querySelectorAll('.demo-list > div').forEach(row => {
    const dt = row.querySelector('dt');
    const arrow = row.querySelector('.demo-arrow');
    if (!vis(row)) return;
    if (!dt || !arrow) {
      const text = JSON.stringify(row.textContent.trim().replace(/\s+/g, ' ').slice(0, 30));
      out.push('MISSING dt or .demo-arrow in ' + text);
      return;
    }
    const a = arrow.getBoundingClientRect();
    const rects = [...dt.querySelectorAll('.demo-input')].map(el => el.getBoundingClientRect());
    const walker = document.createTreeWalker(dt, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      range.selectNodeContents(walker.currentNode);
      rects.push(...range.getClientRects());
    }
    const hits = rects.filter(
      r => r.width && r.right > a.left && r.left < a.right && r.bottom > a.top && r.top < a.bottom
    );
    if (hits.length) {
      const chip = row.querySelector('.demo-input')?.textContent ?? dt.textContent.trim();
      out.push('DEMO-HITS-ARROW ' + JSON.stringify(chip));
    }
  });
  document.querySelectorAll('.summary').forEach(s => {
    if (!vis(s)) return;
    const val = [...s.children].find(
      k => !k.classList.contains('summary-key') && !k.classList.contains('summary-note')
    );
    const note = s.querySelector('.summary-note');
    const label = s.textContent.trim().slice(0, 30);
    if (val && lines(val) > 1) out.push('VALUE-WRAP ' + label);
    if (note && val) {
      const ownLine = note.getBoundingClientRect().top >= val.getBoundingClientRect().bottom - 2;
      const dot = getComputedStyle(note, '::before');
      const hasDot = dot.content !== 'none' && dot.content !== 'normal';
      if (ownLine && hasDot && dot.position !== 'absolute') out.push('DOT-STARTS-LINE ' + label);
    }
  });
  document.querySelectorAll('.returns').forEach(r => {
    if (!vis(r)) return;
    const notes = [
      ...r.querySelectorAll(':scope .summary-grid .summary-note, :scope > .summary .summary-note'),
    ].filter(vis);
    const keyed = [...r.querySelectorAll('.summary-key')].filter(vis);
    if (keyed.length > 1) {
      const xs = [...new Set(notes.map(n => Math.round(n.getBoundingClientRect().left)))];
      if (xs.length > 1) out.push('NOTES-MISALIGNED ' + xs.join(','));
    }
  });
  const gh = [document.querySelector('.header-github'), document.querySelector('.menu-github')];
  const shown = gh.filter(el => el && getComputedStyle(el).display !== 'none');
  if (shown.length !== 1) out.push('GITHUB count=' + shown.length);
  const theme = document.querySelector('.theme-toggle');
  if (!vis(theme)) out.push('THEME hidden');
  document.querySelectorAll('.header-bar > *, .header-actions > *').forEach(el => {
    if (!vis(el)) return;
    const r = el.getBoundingClientRect();
    if (r.right > W - 4 || r.left < 0)
      out.push('HEADER-EDGE ' + name(el) + ' ' + Math.round(r.right));
    if (r.height > 60) out.push('HEADER-TALL ' + name(el) + ' ' + r.height);
  });
  need('.header-bar');
  const nav = document.querySelector('.site-nav');
  const actions = need('.header-actions');
  const lastLink = nav?.querySelector('ul')?.lastElementChild;
  if (vis(nav) && lastLink && actions) {
    const last = lastLink.getBoundingClientRect();
    const act = actions.getBoundingClientRect();
    if (last.right > act.left - 4) {
      out.push('NAV-COLLIDES ' + Math.round(last.right) + '>' + Math.round(act.left));
    }
  }
  const brand = need('.brand');
  if (brand && brand.getBoundingClientRect().height > 50) out.push('BRAND-WRAP');
  const content = need('.doc-content');
  if (content) {
    const col = content.getBoundingClientRect();
    content.querySelectorAll('*').forEach(el => {
      if (!vis(el) || el.closest('pre, .tabs, .install-pill')) return;
      const r = el.getBoundingClientRect();
      if (r.width && r.right > col.right + 1) {
        const text = JSON.stringify(el.textContent.trim().slice(0, 30));
        out.push('COL-OVER ' + name(el) + ' ' + Math.round(r.right - col.right) + ' ' + text);
      }
    });
  }
  return [...new Set(out)];
}

async function toggleDemo() {
  const demo = document.querySelector('[data-demo]');
  if (!demo) return '[data-demo]';
  const more = demo.querySelector('[data-demo-more]');
  if (!more) return '[data-demo-more]';
  const snapshot = () => ({
    height: demo.getBoundingClientRect().height,
    rows: [...demo.querySelectorAll('.demo-list > div')]
      .filter(row => row.getClientRects().length && getComputedStyle(row).visibility !== 'hidden')
      .map(row => row.querySelector('.demo-input')?.textContent),
    geometry: [...demo.querySelectorAll('.demo-list > div:not(.demo-extra)')].map(row =>
      [...row.querySelectorAll('dt, .demo-input, .demo-opts, .demo-arrow, dd > span')].map(el => {
        const rect = el.getBoundingClientRect();
        return [
          rect.left,
          rect.top - demo.getBoundingClientRect().top,
          rect.width,
          rect.height,
        ].map(Math.round);
      })
    ),
  });
  const before = snapshot();
  more.click();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  return {
    expanded: more.getAttribute('aria-expanded') === 'true',
    before,
    after: snapshot(),
  };
}

const CURATED_ROWS = ['5\' 11"', 'eighty kilograms', '5 foots 10 inc', 'not a measurement'];
const ALL_ROWS = [...CURATED_ROWS, '150 lbs', 'five foot ten', '72,5 kg', '150-180 lbs'];
const sameRows = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);

let options;
let url;
try {
  options = sweepOptions(process.argv.slice(2));
  url = pageUrl(options.page, process.cwd());
} catch (error) {
  console.error(error.message);
  process.exit(EXIT_ERROR);
}

const { from, to, step, touch } = options;
const chrome = requireChrome();
const problems = new Map();
const keyboardProblems = [];
let browser;
try {
  browser = await launchChrome(chrome);
  for (const { problem, scheme, width } of await checkDocsControls(browser, url)) {
    problems.set(problem, [...(problems.get(problem) ?? []), { scheme, width }]);
  }
  for (const { problem, scheme, width } of await checkFocusOrder(browser, url)) {
    problems.set(problem, [...(problems.get(problem) ?? []), { scheme, width }]);
  }
  for (const scheme of ['light', 'dark']) {
    await browser.load(url, { width: 390, height: 844, scale: 1, scheme, touch });
    for (const problem of await checkMenuFocus(browser)) {
      keyboardProblems.push(`${problem} :: ${scheme} 390×844`);
    }
    await browser.load(url, { width: from, height: 900, scale: 1, scheme, touch });
    for (const width of sweepWidths(from, to, step)) {
      await browser.send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 600,
      });
      await sleep(60);
      const found = new Set(await browser.evaluate(`(${probe})()`));
      const open = await browser.evaluate(`(${toggleDemo})()`);
      let broken = false;
      if (typeof open === 'string') {
        found.add('MISSING ' + open);
      } else if (!open.expanded) {
        found.add('DEMO-TOGGLE the "Show all 8 examples" button does not expand the card');
        broken = true;
      } else {
        for (const problem of await browser.evaluate(`(${probe})()`)) {
          if (!found.has(problem)) found.add(problem + ' [expanded]');
        }
        if (!sameRows(open.before.rows, CURATED_ROWS)) {
          found.add('DEMO-ROWS the collapsed card does not show the four curated examples');
        }
        if (!sameRows(open.after.rows, ALL_ROWS)) {
          found.add('DEMO-ROWS expansion does not append the remaining four examples in order');
        }
        if (open.after.height <= open.before.height) {
          found.add('DEMO-HEIGHT appended rows do not increase the card height');
        }
        if (!sameRows(open.after.geometry, open.before.geometry)) {
          found.add('DEMO-SHIFT expansion moves or resizes the original examples');
        }
        const shut = await browser.evaluate(`(${toggleDemo})()`);
        if (typeof shut === 'string' || shut.expanded) {
          found.add('DEMO-TOGGLE a second press does not collapse the card');
          broken = true;
        } else {
          if (!sameRows(shut.after.rows, CURATED_ROWS)) {
            found.add('DEMO-ROWS collapse does not restore the four curated examples');
          }
          if (Math.round(shut.after.height) !== Math.round(open.before.height)) {
            found.add('DEMO-HEIGHT collapse does not restore the initial card height');
          }
          if (!sameRows(shut.after.geometry, shut.before.geometry)) {
            found.add('DEMO-SHIFT collapse moves or resizes the original examples');
          }
          for (const problem of await browser.evaluate(`(${probe})()`)) {
            if (!found.has(problem)) found.add(problem + ' [collapsed again]');
          }
        }
      }
      if (broken) await browser.load(url, { width, height: 900, scale: 1, scheme, touch });
      if ([from, to, 390, 1440].includes(width)) {
        await browser.send('Emulation.setDeviceMetricsOverride', {
          width,
          height: width < 600 ? 844 : 900,
          deviceScaleFactor: 1,
          mobile: width < 600,
        });
        for (const problem of await checkFocus(browser, scheme)) found.add(problem);
      }
      for (const problem of found) {
        problems.set(problem, [...(problems.get(problem) ?? []), { scheme, width }]);
      }
    }
  }
  for (const { problem, scheme, width } of await noScriptNavigation(browser, url)) {
    problems.set(problem, [...(problems.get(problem) ?? []), { scheme, width }]);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = EXIT_ERROR;
} finally {
  await browser?.close();
}

if (process.exitCode !== EXIT_ERROR) {
  for (const problem of keyboardProblems) console.log(problem);
  for (const [problem, places] of problems) {
    console.log(`${problem} :: ${formatPlaces(places, step)}`);
  }
  if (problems.size) {
    const places = new Set([...problems.values()].flat().map(p => `${p.scheme} ${p.width}`));
    const visited = 2 * sweepWidths(from, to, step).length;
    console.log(
      `\nProblems at ${places.size} theme/width combinations (${visited} layout checks plus no-script navigation).`
    );
    process.exitCode = 1;
  } else {
    console.log(
      `No problems between ${from} and ${to}px, in light and dark, or with no-script navigation at 390 and 1440px.`
    );
  }
  if (keyboardProblems.length) process.exitCode = 1;
  else console.log('Phone menu keyboard focus passes at 390×844, in light and dark.');
}
