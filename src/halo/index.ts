import { saturate } from "../core/colors.js";
import { acquire, type Effect } from "../core/effect.js";
import { createBlurGlow, createGlow } from "../core/glow.js";
import { createLayer } from "../core/layer.js";
import { whileOnScreen } from "../core/on-screen.js";
import type { EdgeColors } from "../core/sample.js";
import { followCorners } from "./corners.js";

/** Under `prefers-reduced-motion`, the halo changes at most this often (ms): no flicker. */
const CALM_MS = 1000;

/** The same edges with every color's saturation pushed. */
const pushed = (edges: EdgeColors): EdgeColors => ({
  ...edges,
  bottom: edges.bottom.map(saturate),
  left: edges.left.map(saturate),
  right: edges.right.map(saturate),
  top: edges.top.map(saturate),
});

/** The video's rounded shape, from the corner variables `followCorners` writes. */
const BACKING_RADIUS = ["top-left", "top-right", "bottom-right", "bottom-left"]
  .map((corner) => `var(--vl-radius-${corner},0px)`)
  .join(" ");

export interface HaloOptions {
  /** Strength of the halo at the video's edge, 0 to 1. Default 0.85. */
  opacity?: number;
  /** How far the halo reaches from the video, in px. Default 140. */
  reach?: number;
  /**
   * `"vibrant"` (default): bands that fade with the distance, each color
   * straight out from its edge, saturation pushed. `"natural"`: the edges' own
   * colors as one soft cloud, drawn with a CSS blur.
   */
  variant?: "natural" | "vibrant";
}

/**
 * The glow around the video, in the colors of its edges: bands fading into
 * nothing (`"vibrant"`) or one blurred cloud (`"natural"`).
 * It draws every sampled frame as it comes (raw edge colors, no smoothing),
 * and nothing while it is off screen.
 * `reach` and `opacity` set the CSS variables `--vl-reach` and
 * `--vl-opacity` on its layer, which win over the same
 * variables set higher up; use those for a length that is not in px. The
 * corners follow the rounded shape the eye sees: the video's `border-radius`,
 * else that of the first ancestor that clips it, read again when that element
 * resizes or ends a transition. Under
 * `prefers-reduced-motion` it repaints at most once a second.
 */
export const halo: Effect<HaloOptions> = (source, element, options) => {
  const {
    element: host,
    release,
    video,
    watcher,
  } = acquire(source, element, options, true);
  const blurred = options?.variant === "natural";
  // The video can paint nothing for a moment (entering Picture-in-Picture):
  // the page then shows black, like the browser's own placeholder, not the
  // halo. Created before the glow's layer so it comes after it in the DOM, and
  // outside it so the natural variant's blur does not spread the black. Inset
  // by 1px: a backing with the exact edge darkens the video's antialiased edge
  // pixels (a dark line on sub-pixel positions).
  const backing = createLayer(host);
  backing.element.style.background = "#000";
  backing.element.style.inset = "1px";
  backing.element.style.borderRadius = BACKING_RADIUS;
  const glow = blurred ? createBlurGlow(host) : createGlow(host);
  const draw = (edges: EdgeColors) =>
    glow.update(blurred ? edges : pushed(edges));
  glow.element.dataset.vl = "halo";
  const stopCorners = followCorners(video, host, [
    glow.element,
    backing.element,
  ]);
  if (options?.reach !== undefined) {
    glow.element.style.setProperty("--vl-reach", `${options.reach}px`);
  }
  if (options?.opacity !== undefined) {
    glow.element.style.setProperty("--vl-opacity", String(options.opacity));
  }
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let latest: EdgeColors | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = Number.NEGATIVE_INFINITY;
  const paint = () => {
    timer = undefined;
    last = performance.now();
    if (latest) {
      draw(latest);
    }
  };
  const onEdges = (edges: EdgeColors) => {
    if (!calm.matches) {
      draw(edges);
      return;
    }
    latest = edges;
    timer ??= setTimeout(
      paint,
      Math.max(0, last + CALM_MS - performance.now())
    );
  };
  const seen = whileOnScreen(glow.element, onEdges);
  const stopSamples = watcher.onSample(seen);
  return () => {
    clearTimeout(timer);
    stopSamples();
    seen.stop();
    stopCorners();
    glow.destroy();
    backing.destroy();
    release();
  };
};
