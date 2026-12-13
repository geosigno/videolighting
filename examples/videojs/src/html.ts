import "@videojs/html/video/player";
import "@videojs/html/video/skin";
import "@videojs/html/media/hls-video";
import { ambient, halo } from "videolighting";

// <hls-video> keeps its native <video> in a shadow root, exposed as `.target`.
const media = document.querySelector("#video") as HTMLElement & {
  target: HTMLVideoElement;
};
halo(media.target, document.querySelector("#glow") as HTMLElement);
ambient(media.target, document.querySelector(".page") as HTMLElement);
