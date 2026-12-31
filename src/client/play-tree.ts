// Draws the large health tree on a canvas, thirty times a second while it can be seen. A canvas because 500
// moving leaves are one repaint there; as SVG or HTML the browser would lay out and paint each of them.

import { treeMotion, type Tone } from "@/lib/tree-motion";

const LIMB_WIDTHS = [11, 7.5, 5, 3.2, 2, 1.4];
/** The canvas shows this much of the tree's 400 x 392 box: it's 115% as wide as its place on the page. */
const LEFT = -16 - 432 * 0.075;
const WIDTH = 432 * 1.15;
const FRAME_MS = 1000 / 30;
/** After a pause (another tab, scrolled away) it goes on from where it was, rather than catching up. */
const LONGEST_STEP = 0.1;
/** Of the canvas, in its own pixels: zoomed far in, it goes soft rather than slow. */
const WIDEST = 3000;

/** Screen pixels to a CSS pixel. A pinch zooms without changing `devicePixelRatio`. */
const density = () => (devicePixelRatio || 1) * Math.max(1, window.visualViewport?.scale ?? 1);

export type PlayingTree = { set: (score: number) => void; stop: () => void };

/** The score last shown, so opening Health plays what changed since you were there. */
let seen: number | undefined;

type Ink = Record<Tone, [string, string]> & { wood: string };

/** The theme's colours, as the canvas can use them. */
function readInk(near: HTMLElement): Ink {
  const probe = near.appendChild(document.createElement("i"));
  const read = (color: string) => {
    probe.style.color = color;
    return getComputedStyle(probe).color;
  };
  const leaf = (name: string): [string, string] => [read(`var(--${name})`), read(`color-mix(in srgb, var(--${name}) 65%, var(--bg))`)];
  const ink: Ink = {
    emerald: leaf("emerald"),
    amber: leaf("amber"),
    crimson: leaf("crimson"),
    bloom: ["#fff", "#fff"],
    wood: read("var(--muted-foreground)"),
  };
  probe.remove();
  return ink;
}

function addLeaf(path: Path2D, x: number, y: number, angle: number, size: number, flat = 1) {
  const c = Math.cos(angle) * size;
  const s = Math.sin(angle) * size;
  const v = 0.62 * flat;
  path.moveTo(x, y);
  path.quadraticCurveTo(x + 0.45 * c + v * s, y + 0.45 * s - v * c, x + 1.25 * c, y + 1.25 * s);
  path.quadraticCurveTo(x + 0.45 * c - v * s, y + 0.45 * s + v * c, x, y);
}

export function playTree(canvas: HTMLCanvasElement, score: number): PlayingTree {
  const ctx = canvas.getContext("2d")!;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const motion = treeMotion(still.matches ? score : (seen ?? score));
  let ink = readInk(canvas.parentElement!);
  let visible = true;
  let frame = 0;
  let last = 0;
  let drawnFor = 0;

  /** As many pixels as the screen has there, or its edges show steps. */
  function fit() {
    drawnFor = density();
    const ratio = Math.min(drawnFor, WIDEST / Math.max(1, canvas.clientWidth));
    const [width, height] = [Math.round(canvas.clientWidth * ratio), Math.round(canvas.clientHeight * ratio)];
    if (width === canvas.width && height === canvas.height) return;
    canvas.width = width;
    canvas.height = height;
    draw();
  }

  function draw() {
    const scale = canvas.width / WIDTH;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, -LEFT * scale, 0);
    const tree = motion.tree();

    ctx.strokeStyle = ink.wood;
    ctx.lineCap = "round";
    const wood = LIMB_WIDTHS.map(() => new Path2D());
    for (const { depth, at } of tree.limbs) {
      const [x, y, bendX, bendY, endX, endY] = at;
      const [[ax, ay], [bx, by], [cx, cy]] = [motion.sway(x, y), motion.sway(bendX, bendY), motion.sway(endX, endY)];
      wood[depth].moveTo(x + ax, y + ay);
      wood[depth].quadraticCurveTo(bendX + bx, bendY + by, endX + cx, endY + cy);
    }
    wood.forEach((path, i) => {
      ctx.lineWidth = LIMB_WIDTHS[i];
      ctx.stroke(path);
    });

    // One fill per colour and shade. Only leaves that are fading or turning need one of their own.
    const fills = new Map<string, Path2D>();
    const fill = (color: string) => {
      let path = fills.get(color);
      if (!path) fills.set(color, (path = new Path2D()));
      return path;
    };
    const alone: { color: string; alpha: number; path: Path2D }[] = [];
    const add = (color: string, alpha: number, shape: (path: Path2D) => void) => {
      if (alpha >= 1) return shape(fill(color));
      const path = new Path2D();
      shape(path);
      alone.push({ color, alpha, path });
    };
    for (const [grown, places, moves] of [
      [motion.leaves, tree.leaves, true],
      [motion.fallen, tree.fallen, false],
    ] as const) {
      grown.forEach((leaf, i) => {
        if (leaf.size < 0.3) return;
        const { x, y, angle, shade } = places[i];
        const [dx, dy] = moves ? motion.sway(x, y) : [0, 0];
        const size = leaf.size * (1 + 0.6 * Math.sin(leaf.cheer * Math.PI));
        const shape = (path: Path2D) => addLeaf(path, x + dx, y + dy, angle + (moves ? motion.flutter(i) : 0), size);
        if (leaf.turned < 1) shape(fill(ink[leaf.was][shade]));
        if (leaf.turned > 0) add(ink[leaf.tone][shade], leaf.turned, shape);
      });
    }
    for (const l of motion.falling) add(ink[l.tone][l.shade], l.fade, (path) => addLeaf(path, l.x, l.y, l.angle, l.size, l.flat));
    // Darker ones first, so the lighter stand in front.
    for (const shade of [1, 0] as const)
      for (const tone of ["emerald", "amber", "crimson"] as const) {
        const path = fills.get(ink[tone][shade]);
        if (!path) continue;
        ctx.fillStyle = ink[tone][shade];
        ctx.fill(path);
      }
    for (const { color, alpha, path } of alone) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fill(path);
    }
    ctx.globalAlpha = 1;

    const blooms = fill(ink.bloom[0]);
    for (const { x, y, r } of tree.blooms) {
      if (r <= 0) continue;
      const [dx, dy] = motion.sway(x, y);
      blooms.moveTo(x + dx + r, y + dy);
      blooms.arc(x + dx, y + dy, r, 0, Math.PI * 2);
    }
    ctx.fillStyle = ink.bloom[0];
    ctx.fill(blooms);
  }

  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    // A little early is on time, or a 60 Hz screen would often skip to every third frame.
    if (now - last < FRAME_MS - 4) return;
    motion.step(Math.min(LONGEST_STEP, (now - last) / 1000));
    last = now;
    // Also when the window moves to another screen, which no event tells of.
    if (drawnFor !== density()) fit();
    draw();
  }
  /** The browser stops asking for frames in a hidden tab by itself. */
  function run() {
    cancelAnimationFrame(frame);
    if (still.matches) {
      motion.settle();
      draw();
    } else if (visible) frame = requestAnimationFrame(tick);
  }

  const resized = new ResizeObserver(fit);
  resized.observe(canvas);
  window.visualViewport?.addEventListener("resize", fit);
  const seenOnScreen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  });
  seenOnScreen.observe(canvas);
  const themed = new MutationObserver(() => {
    ink = readInk(canvas.parentElement!);
    draw();
  });
  themed.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  still.addEventListener("change", run);

  const set = (to: number) => {
    seen = to;
    motion.set(to);
    if (still.matches) run();
  };
  set(score);
  run();

  return {
    set,
    stop() {
      cancelAnimationFrame(frame);
      resized.disconnect();
      window.visualViewport?.removeEventListener("resize", fit);
      seenOnScreen.disconnect();
      themed.disconnect();
      still.removeEventListener("change", run);
    },
  };
}
