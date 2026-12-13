# Video.js 10 + videolighting

A Video.js 10 player (default skin, HLS) with a [videolighting](https://github.com/geosigno/videolighting) halo around it and the page background following the video's colors.

[Open in StackBlitz](https://stackblitz.com/github/geosigno/videolighting/tree/master/examples/videojs)

Two versions, same result:

- **React** (`index.html`, `src/app.tsx`): `@videojs/react` + `videolighting/react` (`LightingProvider`, `Halo`, `Ambient`).
- **HTML custom elements** (`html.html`, `src/html.ts`): `@videojs/html` + `halo()` / `ambient()` from `videolighting`. `<hls-video>` keeps its `<video>` in a shadow root, so the effects get its `.target`.

## Run

```sh
bun install
bun run dev
```

Then open `/` (React) or `/html.html` (HTML).

The effects read the video's pixels, so the stream must be served with CORS headers and the media element carries `crossOrigin="anonymous"`.
