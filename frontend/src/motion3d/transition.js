// 3D page transitions, using the browser's View Transitions API. The browser takes a picture of
// the page before and after the change, and motion3d.css moves the two pictures in space.
// Browsers without it, and people who ask for less motion, get an instant change.
import { flushSync } from 'react-dom';

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
let latest = 0;

/** Resolves when the 3D figure on the new page has drawn, or after a short wait. */
function figureDrawn() {
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener('formcheck:stage-ready', done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 350);
    window.addEventListener('formcheck:stage-ready', done);
  });
}

/**
 * Runs `update` (a React state change) inside a transition.
 * kind: 'next' | 'prev' turn the room, 'deeper' | 'back' move in and out, 'flip' turns the
 * page over, 'enter' | 'leave' fly into and out of the app.
 * athlete: the 3D figure is on both pages, so it travels from one to the other.
 * media: an element on the old page that becomes the picture on the new one.
 * after: runs once the new page is rendered; may return the element the picture lands on.
 */
export function transition(update, kind = 'next', { athlete = false, media = null, after } = {}) {
  if (!document.startViewTransition || calm()) {
    update();
    after?.();
    return;
  }
  const root = document.documentElement;
  const mine = ++latest;
  const named = [];
  const name = (element) => {
    if (!(element instanceof Element)) return;
    element.style.viewTransitionName = 'media';
    named.push(element);
  };
  root.dataset.nav = kind;
  if (athlete) root.dataset.athlete = '';
  else delete root.dataset.athlete;
  if (media) root.dataset.media = '';
  else delete root.dataset.media;
  name(media);

  const view = document.startViewTransition(async () => {
    const waiting = athlete ? figureDrawn() : null;
    flushSync(update);
    named.forEach((el) => { el.style.viewTransitionName = ''; });
    const landing = after?.();
    if (media) name(landing);
    await waiting;
  });
  // While the pictures are moving, the page underneath takes no clicks. So a click ends the
  // movement at once, and one on the top bar is passed on to the button under it.
  const tap = (event) => {
    const { clientX, clientY } = event;
    view.skipTransition();
    view.finished
      .catch(() => {})
      .then(() => document.elementFromPoint(clientX, clientY)?.closest('.topbar button, .lp-top button')?.click());
  };
  window.addEventListener('pointerdown', tap, { capture: true, once: true });

  // A skipped transition rejects `ready`; that is not an error
  view.ready?.catch(() => {});
  view.finished
    .catch(() => {})
    .finally(() => {
      window.removeEventListener('pointerdown', tap, { capture: true });
      named.forEach((el) => { el.style.viewTransitionName = ''; });
      if (mine !== latest) return;
      delete root.dataset.nav;
      delete root.dataset.athlete;
      delete root.dataset.media;
    });
}
