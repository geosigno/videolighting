import "@videojs/react/video/skin.css";
import { HlsVideo } from "@videojs/react/media/hls-video";
import { VideoPlayer, VideoSkin } from "@videojs/react/video";
import { useState } from "react";
import { Ambient, Halo, LightingProvider } from "videolighting/react";

// Any HLS stream served with CORS headers works: the effects read the video's pixels.
const SRC = "https://videolighting.geosigno.fr/video/h264/master.m3u8";

export function App() {
  // The <video> element that Video.js renders, shared by both effects.
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);

  return (
    <LightingProvider video={video}>
      {/* Ambient: the page background follows the video's colors. */}
      <Ambient className="page">
        {/* Halo: a glow around the player, in the colors of the video's edges. */}
        <Halo>
          <VideoPlayer>
            <VideoSkin className="player">
              <HlsVideo
                autoPlay
                crossOrigin="anonymous" // lets videolighting read the pixels
                loop
                muted
                playsInline
                ref={setVideo}
                src={SRC}
              />
            </VideoSkin>
          </VideoPlayer>
        </Halo>
      </Ambient>
    </LightingProvider>
  );
}
