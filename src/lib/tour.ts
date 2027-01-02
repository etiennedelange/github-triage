// Where the tour's card goes beside what it points at (components/triage/tour.tsx). Pure, for the tests.

export type Box = { left: number; top: number; width: number; height: number };
type Size = { width: number; height: number };

const GAP = 14;
/** Kept clear at the edge of the screen. */
export const EDGE = 12;

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

/** Beside it if there's room, else under or over it, else over its lower end. Without `target`, in the middle. */
export function placeCard(target: Box | undefined, card: Size, screen: Size): { left: number; top: number } {
  const maxLeft = Math.max(EDGE, screen.width - card.width - EDGE);
  const maxTop = Math.max(EDGE, screen.height - card.height - EDGE);
  const at = (left: number, top: number) => ({ left: Math.round(clamp(left, EDGE, maxLeft)), top: Math.round(clamp(top, EDGE, maxTop)) });
  if (!target) return at((screen.width - card.width) / 2, (screen.height - card.height) / 2);

  const right = target.left + target.width + GAP;
  const below = target.top + target.height + GAP;
  const left = target.left - GAP - card.width;
  const above = target.top - GAP - card.height;
  // Something low, such as what's in the header, reads better with the card under it than over its neighbours.
  const wide = target.height <= 64 || target.width > target.height * 2;
  const centred = target.left + (target.width - card.width) / 2;
  const fits = {
    right: right <= maxLeft && at(right, target.top),
    left: left >= EDGE && at(left, target.top),
    below: below <= maxTop && at(wide ? centred : target.left, below),
    above: above >= EDGE && at(wide ? centred : target.left, above),
  };
  const order = wide ? (["below", "above", "right", "left"] as const) : (["right", "left", "below", "above"] as const);
  for (const side of order) {
    const place = fits[side];
    if (place) return place;
  }
  return at(centred, maxTop);
}

/** The lit part: a little larger than what it's about, and on the screen whole so its ring shows. */
export function spotlight(target: Box, screen: Size, pad = 6): Box {
  const left = Math.max(3, target.left - pad);
  const top = Math.max(3, target.top - pad);
  return {
    left,
    top,
    width: Math.min(screen.width - 3, target.left + target.width + pad) - left,
    height: Math.min(screen.height - 3, target.top + target.height + pad) - top,
  };
}
