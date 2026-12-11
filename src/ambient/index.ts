import { light, saturate } from "../core/colors.js";
import { acquire, type Effect } from "../core/effect.js";
import { createLayer, type Layer } from "../core/layer.js";
import { whileOnScreen } from "../core/on-screen.js";
import { throttle } from "../core/throttle.js";
import type { Colors, Watcher } from "../core/watcher.js";
import { COMPOSITOR_HINTS } from "./hints.js";
import { mountMosaic } from "./mosaic.js";

export interface AmbientOptions {
  /**
   * `"vibrant"` only: let the blobs drift while the video plays. Default
   * true, and always false under `prefers-reduced-motion`.
   */
  animate?: boolean;
  /** Strength of the colors, 0 to 1. Default 1. */
  opacity?: number;
  /**
   * `"vibrant"` (default): three soft blobs in the picture's most vivid
   * colors, saturation pushed, drifting slowly. `"natural"`: a soft picture
   * of the video's surroundings, in its own colors. Not called `style`:
   * `<Ambient style>` is already the CSS style of the React component.
   */
  variant?: "natural" | "vibrant";
}

/**
 * Three soft blobs in the video's vivid colors and its mean, saturation
 * pushed, drifting slowly, like a music player's background. The colors are CSS
 * custom properties on the layer (`--vl-primary`, `--vl-secondary`,
 * `--vl-mean`); each blob is one radial gradient from its color to
 * transparent. A gradient with no mask measured about 40 % less GPU than a flat
 * color under a fixed radial mask, for the same picture. There is no base: the
 * page shows under the blobs, and each color is painted as a light (`light`),
 * so a dark color only tints a light page instead of darkening it.
 */
const BLOBS = [
  {
    color: "--vl-primary",
    drift: "translate(40%, 25%) scale(1.25)",
    duration: 23_000,
    place: "left:-20%;top:-30%",
  },
  {
    color: "--vl-secondary",
    drift: "translate(-35%, 30%) scale(0.85)",
    duration: 29_000,
    place: "right:-25%;top:10%",
  },
  {
    color: "--vl-mean",
    drift: "translate(30%, -35%) scale(1.15)",
    duration: 19_000,
    place: "left:15%;bottom:-45%",
  },
] as const;

/**
 * The blobs change color at most every this many ms (30 times a second), not
 * on every display frame: each write repaints the three gradients. Measured on
 * a 120 Hz screen (Chrome): 6 points of a core less in the page's process and 8
 * less in the GPU's, for a color that fades over a tenth of a second anyway.
 */
const WRITE_MS = 33;

const HINT = COMPOSITOR_HINTS ? ";will-change:transform" : "";

function mountBlobs(
  layer: Layer,
  watcher: Watcher,
  video: HTMLVideoElement,
  options?: AmbientOptions
): () => void {
  const still =
    options?.animate === false ||
    matchMedia("(prefers-reduced-motion: reduce)").matches;
  const drifts: Animation[] = [];
  for (const blob of BLOBS) {
    const dot = document.createElement("div");
    dot.style.cssText = `position:absolute;${blob.place};width:85%;aspect-ratio:1;border-radius:50%;background:radial-gradient(closest-side,var(${blob.color}),transparent)${HINT}`;
    dot.style.opacity = String(options?.opacity ?? 1);
    layer.element.append(dot);
    if (!still) {
      drifts.push(
        dot.animate(
          [
            { transform: "translate(0, 0) scale(1)" },
            { transform: blob.drift },
          ],
          {
            direction: "alternate",
            duration: blob.duration,
            easing: "ease-in-out",
            iterations: Number.POSITIVE_INFINITY,
          }
        )
      );
    }
  }

  const write = throttle(({ mean, vibrant }: Colors) => {
    layer.setVar("--vl-primary", light(vibrant.primary));
    layer.setVar("--vl-secondary", light(vibrant.secondary));
    layer.setVar("--vl-mean", light(saturate(mean)));
  }, WRITE_MS);
  /**
   * The blobs drift only while the video plays: a paused video leaves the page
   * still. Measured in Chrome (M1 Pro, full window, 2x): the drift alone kept
   * the GPU at 4 to 6 % of a core and the page at 2 to 3 %.
   */
  const follow = () => {
    for (const drift of drifts) {
      if (video.paused) {
        drift.pause();
      } else {
        drift.play();
      }
    }
  };
  follow();
  video.addEventListener("play", follow);
  video.addEventListener("pause", follow);
  const seen = whileOnScreen(layer.element, write);
  const stop = watcher.subscribe(seen);
  return () => {
    write.cancel();
    seen.stop();
    stop();
    video.removeEventListener("play", follow);
    video.removeEventListener("pause", follow);
  };
}

export const ambient: Effect<AmbientOptions> = (source, element, options) => {
  const {
    element: host,
    release,
    video,
    watcher,
  } = acquire(source, element, options);
  const layer = createLayer(host);
  layer.element.dataset.vl = "ambient";
  if (COMPOSITOR_HINTS) {
    layer.element.style.contain = "paint";
  }
  const stop =
    options?.variant === "natural"
      ? mountMosaic(layer, watcher, options?.opacity)
      : mountBlobs(layer, watcher, video, options);
  return () => {
    stop();
    layer.destroy();
    release();
  };
};
