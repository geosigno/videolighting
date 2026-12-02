import Hls from "hls.js";

/**
 * What we expect from our plugin on a given video source, in Chrome:
 * - readable: colors can be extracted
 * - blocked: the video plays but the browser refuses to give its pixels
 * - noplay: the video itself never plays
 * - unknown: no prior knowledge, just observe
 *
 * Expectations were pinned from observed Chrome behavior: this page doubles as
 * a regression check. Other browsers are what we are here to discover.
 */
export type Expect = "readable" | "blocked" | "noplay" | "unknown";

/** Base URLs of the "other origins" started by `bun run servers`. */
export interface Urls {
  /** Full CORS. */
  cors: string;
  /** CORS headers on full responses only, missing on 206. */
  corsNoRange: string;
  /** No CORS headers at all. */
  noCors: string;
  /** Same origin as the page (relative URLs). */
  same: string;
}

export interface Prepared {
  cleanup?: () => void;
  /** Extra explanation shown when the video never becomes ready. */
  diagnostics?: () => string | undefined;
  video: HTMLVideoElement;
}

export type Preparation = Prepared | { skip: string };

export interface CompatCase {
  /** Runs once the video is ready, before reading colors (seeking, ...). */
  afterReady?: (video: HTMLVideoElement) => Promise<void>;
  detail: string;
  expect: Expect;
  group: string;
  id: string;
  prepare: (urls: Urls) => Promise<Preparation> | Preparation;
  title: string;
}

const MP4 = "/compat/mire.mp4";
const WEBM = "/compat/mire.webm";
const FRAGMENTED = "/compat/mire-frag.mp4";
const HLS_PLAYLIST = "/compat/hls/index.m3u8";
const ENCRYPTED = "/compat/mire-enc.mp4";
const H264_CODEC = 'video/mp4; codecs="avc1.64001E"';
const HLS_MIME = "application/vnd.apple.mpegurl";
/** Stream used by the Video.js 10 demo (hosted by Mux). */
export const MUX_URL =
  "https://stream.mux.com/BV3YZtogl89mg9VcNBhhnHm02Y34zI1nlMuMQfAbl3dM.m3u8";

// Same key as in make-assets.sh (ClearKey test, not representative of Widevine).
const CLEARKEY_KEY = "000102030405060708090a0b0c0d0e0f";
const CLEARKEY_KID = "101112131415161718191a1b1c1d1e1f";

function makeVideo(crossOrigin?: "anonymous"): HTMLVideoElement {
  const video = document.createElement("video");
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = "auto";
  video.width = 160;
  if (crossOrigin) {
    // Must be set before `src`, like an integrator would write the attribute.
    video.crossOrigin = crossOrigin;
  }
  return video;
}

export function plain(url: string, crossOrigin?: "anonymous"): Prepared {
  const video = makeVideo(crossOrigin);
  video.src = url;
  return { video };
}

function once(target: EventTarget, type: string, ms = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`timeout waiting for "${type}"`)),
      ms
    );
    target.addEventListener(
      type,
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}

async function seekToThreeSeconds(video: HTMLVideoElement): Promise<void> {
  video.currentTime = 3;
  try {
    await once(video, "seeked", 5000);
  } catch {
    // A failed seek shows up as a read error or a stalled video afterwards.
  }
}

const hexToBytes = (hex: string): Uint8Array =>
  Uint8Array.from(hex.match(/../gu) ?? [], (pair) => Number.parseInt(pair, 16));

const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

async function blobVideo(url: string): Promise<Prepared> {
  const blob = await (await fetch(url)).blob();
  const objectUrl = URL.createObjectURL(blob);
  const video = makeVideo();
  video.src = objectUrl;
  return { cleanup: () => URL.revokeObjectURL(objectUrl), video };
}

/** What hls.js / dash.js do: fetch segments with CORS, play from a blob: URL. */
async function mediaSourceVideo(url: string): Promise<Preparation> {
  if (typeof MediaSource === "undefined") {
    return {
      skip: "MediaSource unavailable (iPhone before iOS 17.1: ManagedMediaSource is not handled by this test)",
    };
  }
  if (!MediaSource.isTypeSupported(H264_CODEC)) {
    return { skip: `codec not supported in MediaSource: ${H264_CODEC}` };
  }
  const source = new MediaSource();
  const objectUrl = URL.createObjectURL(source);
  const video = makeVideo();
  video.src = objectUrl;
  await once(source, "sourceopen");
  const buffer = source.addSourceBuffer(H264_CODEC);
  const data = await (await fetch(url)).arrayBuffer();
  buffer.appendBuffer(data);
  await once(buffer, "updateend");
  return { cleanup: () => URL.revokeObjectURL(objectUrl), video };
}

export function hlsJsVideo(url: string): Preparation {
  if (!Hls.isSupported()) {
    return { skip: "hls.js not supported (no MediaSource)" };
  }
  const video = makeVideo();
  const hls = new Hls();
  let fatal: string | undefined;
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (data.fatal) {
      fatal = `hls.js ${data.type} / ${data.details}`;
    }
  });
  hls.loadSource(url);
  hls.attachMedia(video);
  return { cleanup: () => hls.destroy(), diagnostics: () => fatal, video };
}

export function nativeHlsVideo(
  url: string,
  crossOrigin?: "anonymous"
): Preparation {
  const video = makeVideo(crossOrigin);
  if (!video.canPlayType(HLS_MIME)) {
    return { skip: "native HLS not supported here (expected outside Safari)" };
  }
  video.src = url;
  return { video };
}

/** A live-like source: a MediaStream fed by an animated canvas. */
function streamVideo(): Prepared {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 180;
  const context = canvas.getContext("2d");
  let step = 0;
  const timer = setInterval(() => {
    if (!context) {
      return;
    }
    step += 1;
    const hue = (step * 4) % 360;
    context.fillStyle = `hsl(${hue} 90% 50%)`;
    context.fillRect(0, 0, 160, 180);
    context.fillStyle = `hsl(${(hue + 120) % 360} 90% 50%)`;
    context.fillRect(160, 0, 160, 180);
  }, 40);
  const stream = canvas.captureStream(25);
  const video = makeVideo();
  video.srcObject = stream;
  return {
    cleanup: () => {
      clearInterval(timer);
      for (const track of stream.getTracks()) {
        track.stop();
      }
    },
    video,
  };
}

/** Encrypted mp4 played through EME with the browser's ClearKey implementation. */
function emeVideo(url: string): Preparation {
  if (!navigator.requestMediaKeySystemAccess) {
    return { skip: "EME unavailable" };
  }
  const video = makeVideo();
  let problem: string | undefined;

  video.addEventListener("encrypted", async (event) => {
    try {
      const access = await navigator.requestMediaKeySystemAccess(
        "org.w3.clearkey",
        [
          {
            initDataTypes: [event.initDataType || "keyids", "cenc", "keyids"],
            videoCapabilities: [{ contentType: H264_CODEC }],
          },
        ]
      );
      const keys = await access.createMediaKeys();
      await video.setMediaKeys(keys);
      const session = keys.createSession();
      session.addEventListener("message", async () => {
        const license = {
          keys: [
            {
              k: base64Url(hexToBytes(CLEARKEY_KEY)),
              kid: base64Url(hexToBytes(CLEARKEY_KID)),
              kty: "oct",
            },
          ],
        };
        await session.update(new TextEncoder().encode(JSON.stringify(license)));
      });
      if (event.initData) {
        await session.generateRequest(event.initDataType, event.initData);
      }
    } catch (error) {
      problem = `EME: ${error instanceof Error ? error.message : String(error)}`;
    }
  });
  video.src = url;
  return { diagnostics: () => problem, video };
}

export const CASES: CompatCase[] = [
  // --- Plain <video src> ---------------------------------------------------
  {
    detail: "The simplest case: a file served by the same site.",
    expect: "readable",
    group: "<video src> file",
    id: "same-mp4",
    prepare: (urls) => plain(`${urls.same}${MP4}`),
    title: "Same origin, mp4",
  },
  {
    detail:
      "VP9. Safari had a bug that treats every WebM as unreadable (WebKit 307812).",
    expect: "readable",
    group: "<video src> file",
    id: "same-webm",
    prepare: (urls) => plain(`${urls.same}${WEBM}`),
    title: "Same origin, WebM",
  },
  {
    detail: "File downloaded with fetch, then played from a blob: URL.",
    expect: "readable",
    group: "<video src> file",
    id: "same-blob",
    prepare: (urls) => blobVideo(`${urls.same}${MP4}`),
    title: "Same origin, blob:",
  },
  {
    detail:
      "Other origin, no CORS header, no crossorigin attribute. This is the wall.",
    expect: "blocked",
    group: "<video src> file",
    id: "x-nocors",
    prepare: (urls) => plain(`${urls.noCors}${MP4}`),
    title: "Other origin, NO CORS",
  },
  {
    detail:
      "Server with CORS + crossorigin=anonymous attribute: the clean case.",
    expect: "readable",
    group: "<video src> file",
    id: "x-cors-attr",
    prepare: (urls) => plain(`${urls.cors}${MP4}`, "anonymous"),
    title: "Other origin, CORS + crossorigin",
  },
  {
    detail:
      "The server sends CORS but the integrator forgot the attribute: the request stays no-cors, so it is blocked.",
    expect: "blocked",
    group: "<video src> file",
    id: "x-cors-noattr",
    prepare: (urls) => plain(`${urls.cors}${MP4}`),
    title: "Other origin, CORS but NO attribute",
  },
  {
    detail:
      "Trap: the attribute alone, without CORS on the server, keeps the video from loading.",
    expect: "noplay",
    group: "<video src> file",
    id: "x-nocors-attr",
    prepare: (urls) => plain(`${urls.noCors}${MP4}`, "anonymous"),
    title: "Other origin, attribute but NO server CORS",
  },
  {
    afterReady: seekToThreeSeconds,
    detail: "Seeking in the video triggers Range requests (206).",
    expect: "readable",
    group: "<video src> file",
    id: "x-cors-seek",
    prepare: (urls) => plain(`${urls.cors}${MP4}`, "anonymous"),
    title: "CORS + seek (Range)",
  },
  {
    afterReady: seekToThreeSeconds,
    detail:
      "Misconfigured CDN: CORS on 200 responses but not on 206. Observed in Chrome: the video no longer plays at all (playback uses Range requests).",
    expect: "noplay",
    group: "<video src> file",
    id: "x-cors206-missing",
    prepare: (urls) => plain(`${urls.corsNoRange}${MP4}`, "anonymous"),
    title: "CORS missing on 206 responses",
  },

  // --- MediaSource and players ---------------------------------------------
  {
    detail:
      "Segments fetched with CORS, then appended to a MediaSource, like hls.js.",
    expect: "readable",
    group: "MediaSource and players",
    id: "mse-cors",
    prepare: (urls) => mediaSourceVideo(`${urls.cors}${FRAGMENTED}`),
    title: "Hand-made MediaSource, CORS segments",
  },
  {
    detail: "hls.js, playlist and segments from the same site.",
    expect: "readable",
    group: "MediaSource and players",
    id: "hlsjs-same",
    prepare: (urls) => hlsJsVideo(`${urls.same}${HLS_PLAYLIST}`),
    title: "hls.js, same origin",
  },
  {
    detail: "hls.js, playlist and segments on another domain with CORS.",
    expect: "readable",
    group: "MediaSource and players",
    id: "hlsjs-cors",
    prepare: (urls) => hlsJsVideo(`${urls.cors}${HLS_PLAYLIST}`),
    title: "hls.js, other origin + CORS",
  },
  {
    detail: "hls.js cannot even read the segments without CORS.",
    expect: "noplay",
    group: "MediaSource and players",
    id: "hlsjs-nocors",
    prepare: (urls) => hlsJsVideo(`${urls.noCors}${HLS_PLAYLIST}`),
    title: "hls.js, other origin, NO CORS",
  },
  {
    detail:
      "The browser's engine reads the HLS itself (Safari, iOS, and recent Chrome). Observed readable in Chrome; to compare on Safari.",
    expect: "readable",
    group: "MediaSource and players",
    id: "native-hls-same",
    prepare: (urls) => nativeHlsVideo(`${urls.same}${HLS_PLAYLIST}`),
    title: "Native HLS, same origin",
  },
  {
    detail:
      "Native HLS, other domain with CORS and the attribute. Observed readable in Chrome; to compare on Safari.",
    expect: "readable",
    group: "MediaSource and players",
    id: "native-hls-cors",
    prepare: (urls) =>
      nativeHlsVideo(`${urls.cors}${HLS_PLAYLIST}`, "anonymous"),
    title: "Native HLS, other origin + CORS + attribute",
  },
  {
    detail:
      "Native HLS, other domain without CORS: the most common iPhone case. Observed blocked in Chrome; to compare on Safari.",
    expect: "blocked",
    group: "MediaSource and players",
    id: "native-hls-nocors",
    prepare: (urls) => nativeHlsVideo(`${urls.noCors}${HLS_PLAYLIST}`),
    title: "Native HLS, other origin, NO CORS",
  },

  // --- Other sources -------------------------------------------------------
  {
    detail: "Generated stream (srcObject), like a live stream or a webcam.",
    expect: "readable",
    group: "Other sources",
    id: "stream",
    prepare: () => streamVideo(),
    title: "MediaStream (srcObject)",
  },
  {
    detail:
      "INCONCLUSIVE case: the encrypted test file does not decode in Chrome (decode error), probably a flaw in how ffmpeg generated it. In any case it represents neither Widevine nor FairPlay, which remain untested.",
    expect: "unknown",
    group: "Other sources",
    id: "eme-clearkey",
    prepare: (urls) => emeVideo(`${urls.same}${ENCRYPTED}`),
    title: "Encrypted video (EME ClearKey)",
  },

  // --- Real-world source: the Video.js 10 demo stream (Mux) -----------------
  {
    detail:
      "Real HLS stream of the Video.js 10 demo, hosted by Mux (the playlist sends access-control-allow-origin: *). Needs internet. Observed readable in Chrome.",
    expect: "readable",
    group: "Real source: Video.js 10 demo (Mux)",
    id: "mux-hlsjs",
    prepare: () => hlsJsVideo(MUX_URL),
    title: "Mux through hls.js",
  },
  {
    detail:
      "The same stream in native HLS, without the crossorigin attribute. Observed in Chrome: playback refused (MediaError 4), cause unknown. On Safari (iPhone 16e, 27.2): the video plays but its frames are unreadable (SecurityError, tainted video).",
    expect: "noplay",
    group: "Real source: Video.js 10 demo (Mux)",
    id: "mux-native",
    prepare: () => nativeHlsVideo(MUX_URL),
    title: "Mux in native HLS, no attribute",
  },
  {
    detail:
      "The same stream in native HLS with crossorigin=anonymous, as an integrator would write it. Observed readable in Chrome (the quality goes up to 4K).",
    expect: "readable",
    group: "Real source: Video.js 10 demo (Mux)",
    id: "mux-native-attr",
    prepare: () => nativeHlsVideo(MUX_URL, "anonymous"),
    title: "Mux in native HLS, with crossorigin",
  },
];
