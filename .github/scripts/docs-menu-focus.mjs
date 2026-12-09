import { sleep } from './docs-chrome.mjs';

function focusState() {
  const menu = document.querySelector('[data-page-menu]');
  const el = document.activeElement;
  const r = el.getBoundingClientRect();
  const points = [
    [r.left + r.width / 2, r.top + r.height / 2],
    [r.left + 1, r.top + r.height / 2],
    [r.right - 1, r.top + r.height / 2],
    [r.left + r.width / 2, r.top + 1],
    [r.left + r.width / 2, r.bottom - 1],
  ];
  return {
    open: menu.open,
    inside: menu.contains(el),
    summary: el === menu.querySelector('summary'),
    theme: el.matches('button.theme-toggle'),
    copy: el.matches('.hero button[aria-label="Copy install command"]'),
    visible:
      r.width > 0 &&
      r.height > 0 &&
      r.top >= 0 &&
      r.bottom <= innerHeight &&
      el.matches(':focus-visible') &&
      points.every(([x, y]) => el.contains(document.elementFromPoint(x, y))),
    scrimHidden: document.querySelector('[data-page-scrim]').hidden,
  };
}

export async function checkMenuFocus(browser) {
  const problems = [];
  const ready = await browser.evaluate(`Boolean(
    document.querySelector('[data-page-menu] > summary') &&
    document.querySelector('[data-page-scrim]') &&
    document.querySelector('.hero button[aria-label="Copy install command"]'))`);
  if (!ready) return ['MENU-FOCUS missing phone menu, scrim, or Copy install command'];
  const press = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
    const event = { key, code, windowsVirtualKeyCode, modifiers };
    await browser.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      ...event,
      text: key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined,
    });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  };
  const tab = (back = false) => press('Tab', 'Tab', 9, back ? 8 : 0);
  const state = () => browser.evaluate(`(${focusState})()`);
  const settled = async () => {
    await sleep(500);
    return state();
  };
  const open = async (key, code, keyCode) => {
    await browser.evaluate(`document.querySelector('[data-page-menu] > summary').focus()`);
    await press(key, code, keyCode);
    await sleep(60);
    return (await state()).open;
  };

  if (!(await open('Enter', 'Enter', 13))) {
    problems.push('MENU-FOCUS Enter did not open the phone menu');
  } else {
    let current;
    let visitedLink = false;
    let visitedTheme = false;
    for (let step = 0; step < 40; step++) {
      await tab();
      current = await state();
      if (current.inside && !current.summary) visitedLink = true;
      if (current.theme) visitedTheme = true;
      if (current.copy) break;
    }
    current = await settled();
    if (!visitedLink || !visitedTheme || !current.copy) {
      problems.push('MENU-FOCUS Tab did not traverse the menu and theme control to Copy');
    }
    if (!current.visible || current.open || !current.scrimHidden) {
      problems.push('MENU-FOCUS Tab to Copy leaves focus obscured or the overlay open');
    }
  }

  await browser.evaluate(`document.querySelector('[data-page-menu]').open = false`);
  if (!(await open(' ', 'Space', 32))) {
    problems.push('MENU-FOCUS Space did not open the phone menu');
  } else {
    await tab();
    await tab(true);
    const inside = await state();
    if (!inside.summary || !inside.open) {
      problems.push('MENU-FOCUS Shift+Tab within the menu closed it or lost the summary');
    }
    await tab(true);
    const outside = await settled();
    if (outside.inside || outside.open || !outside.scrimHidden || !outside.visible) {
      problems.push('MENU-FOCUS Shift+Tab out leaves focus obscured or the overlay open');
    }
  }

  for (const [choice, staysOpen, result] of [
    ['[data-page-menu] a[href="#api"]', true, 'location.hash === "#api"'],
    ['button.theme-toggle', false, 'document.documentElement.dataset.themePref === "dark"'],
  ]) {
    await browser.evaluate(`(() => {
      scrollTo({ top: 0, behavior: 'instant' });
      const menu = document.querySelector('[data-page-menu]');
      menu.open = false;
      menu.querySelector('summary').focus();
    })()`);
    await press('Enter', 'Enter', 13);
    await sleep(60);
    const point = await browser.evaluate(`(() => {
      const menu = document.querySelector('[data-page-menu]');
      const choice = document.querySelector(${JSON.stringify(choice)});
      window.pointerFocusCheck = {};
      menu.addEventListener('focusout', event => {
        window.pointerFocusCheck.nullTarget = event.relatedTarget === null;
      }, { once: true });
      choice.addEventListener('mousedown', event => {
        event.preventDefault();
        document.activeElement.blur();
        window.pointerFocusCheck.openDuringPress = menu.open;
      }, { once: true });
      const r = choice.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await browser.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      button: 'left',
      clickCount: 1,
      ...point,
    });
    await browser.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      button: 'left',
      clickCount: 1,
      ...point,
    });
    await sleep(500);
    const worked = await browser.evaluate(`Boolean(window.pointerFocusCheck.nullTarget &&
      window.pointerFocusCheck.openDuringPress === ${staysOpen} && (${result}) &&
      !document.querySelector('[data-page-menu]').open)`);
    if (!worked) problems.push(`MENU-FOCUS pointer choice lost when focus clears: ${choice}`);
  }
  await browser.evaluate(
    `localStorage.removeItem('fluent-measures:theme'); window.fluentMeasuresTheme()`
  );
  return problems;
}
