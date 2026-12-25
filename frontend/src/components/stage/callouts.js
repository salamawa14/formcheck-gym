// The angle boxes that float beside their joints. Each one looks for a spot around its joint
// that covers neither the figure nor another box, keeps it while it stays good, and glides
// there, with a thin line back to the joint.

// Spots around a joint: [which edge of the box is nearest the joint, x offset, y offset]
const SPOTS = [
  [1, 34, -20], [-1, -34, -20], // beside
  [1, 26, -66], [-1, -26, -66], // above
  [1, 26, 26], [-1, -26, 26], // below
  [1, 86, -20], [-1, -86, -20], // further out
  [1, 76, -84], [-1, -76, -84], // far corners, when the figure is large
  [0, 0, -92], [0, 0, 46], // straight above or below
];
const MARGIN = { side: 8, top: 46, bottom: 8 };

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

function rectAt(spot, at, w, h, view) {
  const [edge, dx, dy] = SPOTS[spot];
  const x = at.x + dx - (edge < 0 ? w : edge === 0 ? w / 2 : 0);
  const y = at.y + dy;
  return {
    x: Math.max(MARGIN.side, Math.min(view.w - w - MARGIN.side, x)),
    y: Math.max(MARGIN.top, Math.min(view.h - h - MARGIN.bottom, y)),
    w,
    h,
  };
}

/** How bad a spot is over the whole rep: covering the body or another box, or being far off. */
function cost(item, spot, w, h, frames, placed, view) {
  let covered = 0;
  let worst = 0;
  let clash = 0;
  let away = 0;
  frames.forEach((frame, k) => {
    const at = frame[item.joint];
    const rect = rectAt(spot, at, w, h, view);
    let here = 0;
    for (const p of frame.figure) {
      // p.r is how thick the body is at that point
      if (p.x > rect.x - p.r && p.x < rect.x + rect.w + p.r && p.y > rect.y - p.r && p.y < rect.y + rect.h + p.r) here += 2;
    }
    covered += here;
    worst = Math.max(worst, here);
    for (const other of placed) clash = Math.max(clash, overlap(rect, other[k]));
    away += Math.hypot(rect.x + rect.w / 2 - at.x, rect.y + rect.h / 2 - at.y);
  });
  const preferred = SPOTS[spot][0] === item.side ? 0 : 1.5;
  return covered / frames.length + worst * 0.4 + clash * 0.08 + (away / frames.length) * 0.06 + preferred;
}

/**
 * Places every box for one frame. `items` are { el, line, joint, side, value }; `now` is
 * where the joints are on screen, `frames` the same at moments through the rep, and `memory`
 * a WeakMap kept between frames. Returns true while a box is still on its way.
 */
export function placeCallouts(items, { view, now, frames, memory, dt, still }) {
  const ease = still ? 1 : 1 - Math.exp(-dt * 10);
  const placed = []; // one rectangle per moment of the rep for each box already placed
  let moving = false;
  items.forEach((item) => {
    const { el, line, joint, value } = item;
    const at = now[joint];
    if (el.lastChild.textContent !== value) el.lastChild.textContent = value;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let state = memory.get(el);
    let best = 0;
    let bestCost = Infinity;
    let keptCost = Infinity;
    for (let spot = 0; spot < SPOTS.length; spot += 1) {
      const score = cost(item, spot, w, h, frames, placed, view);
      if (score < bestCost) {
        best = spot;
        bestCost = score;
      }
      if (state && spot === state.spot) keptCost = score;
    }
    // Stay put unless another spot is clearly better, and not twice in quick succession
    let { spot, since } = state ?? { spot: best, since: 0 };
    since += dt;
    if (state && bestCost < keptCost - 4) {
      if (since > 0.8) {
        spot = best;
        since = 0;
      } else moving = true; // ask for another frame, so the move happens even when paused
    }
    placed.push(frames.map((frame) => rectAt(spot, frame[joint], w, h, view)));
    // The box travels as an offset from its joint, so it moves with the body without trailing
    const goal = rectAt(spot, at, w, h, view);
    const offset = { x: goal.x - at.x, y: goal.y - at.y };
    if (!state) state = { dx: offset.x, dy: offset.y };
    state.dx += (offset.x - state.dx) * ease;
    state.dy += (offset.y - state.dy) * ease;
    state.spot = spot;
    state.since = since;
    memory.set(el, state);
    if (Math.abs(offset.x - state.dx) > 0.5 || Math.abs(offset.y - state.dy) > 0.5) moving = true;
    const x = at.x + state.dx;
    const y = at.y + state.dy;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    el.style.opacity = '1';
    if (!line) return;
    const endX = Math.max(x, Math.min(x + w, at.x));
    const endY = Math.max(y, Math.min(y + h, at.y));
    line.setAttribute('x1', at.x.toFixed(1));
    line.setAttribute('y1', at.y.toFixed(1));
    line.setAttribute('x2', endX.toFixed(1));
    line.setAttribute('y2', endY.toFixed(1));
    line.style.opacity = Math.hypot(endX - at.x, endY - at.y) > 14 ? '1' : '0';
  });
  return moving;
}
