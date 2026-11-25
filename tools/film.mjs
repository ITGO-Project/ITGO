import path from "node:path";
import { execFile } from "node:child_process";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import ffmpeg from "@ffmpeg-installer/ffmpeg";

const run = promisify(execFile);
export const fps = 12;
export const captureViewport = { width: 420, height: 885 };
export const captureScale = 2;
const width = captureViewport.width * captureScale;
const appHeight = captureViewport.height * captureScale;
const gutter = 32, captionHeight = 246;
const defaultCaptions = new URL("demo.ko.srt", import.meta.url);
const circle = "m 32 0 b 50 0 64 14 64 32 b 64 50 50 64 32 64 b 14 64 0 50 0 32 b 0 14 14 0 32 0";

function timestamp(seconds) {
  const t = Math.round(seconds * 100);
  const hours = Math.floor(t / 360000);
  const minutes = String(Math.floor(t / 6000) % 60).padStart(2, "0");
  const wholeSeconds = String(Math.floor(t / 100) % 60).padStart(2, "0");
  return hours + ":" + minutes + ":" + wholeSeconds + "." + String(t % 100).padStart(2, "0");
}

function subtitleSeconds(clock) {
  const [hours, minutes, seconds] = clock.replace(",", ".").split(":").map(Number);
  return hours * 3600 + minutes * 60 + seconds;
}

function captionEvents(srt, durationSeconds) {
  let previous = 0;
  const cues = srt.trim().replace(/\r/g, "").split(/\n\s*\n/).map((block) => {
    const [, range, ...lines] = block.split("\n");
    const times = range.match(/^(\d{2}:[0-5]\d:[0-5]\d,\d{3}) --> (\d{2}:[0-5]\d:[0-5]\d,\d{3})$/);
    if (!times || !lines.length || lines.length > 2) throw Error("Invalid demo subtitle: " + range);
    const [start, end] = times.slice(1).map(subtitleSeconds);
    if (start !== previous || start >= end) throw Error("Subtitle timing gap or overlap at " + range);
    previous = end;
    const words = lines.map((line) => line.replace(/[{}]/g, "\\$&")).join("\\N");
    return "Dialogue: 3," + timestamp(start) + "," + timestamp(end) +
      ",Caption,,0,0,0,,{\\an5\\pos(" + width / 2 + "," + (captionHeight / 2 - 10) + ")}" + words;
  });
  if (previous !== durationSeconds) throw Error("Subtitles must cover the complete film");
  return cues;
}

function touchEvents({ start, end, x, y }) {
  const position = "\\pos(" + Math.round(x * captureScale) + "," + Math.round(y * captureScale) + ")";
  const tags = "\\an5" + position + "\\clip(0,0," + width + "," + appHeight + ")\\p1\\shad0";
  const timing = timestamp(start) + "," + timestamp(end) + ",Touch,,0,0,0,,";
  const duration = Math.round((end - start) * 1000);
  const grow = "\\fscx76\\fscy76\\t(0," + duration + ",\\fscx172\\fscy172)\\fad(18,165)";
  return [
    "Dialogue: 0," + timing + "{" + tags + grow + "\\bord7\\1a&HFF&\\3c&HFFFFFF&}" + circle,
    "Dialogue: 1," + timing + "{" + tags + grow + "\\bord3\\1a&HFF&\\3c&HF07328&}" + circle,
    "Dialogue: 2," + timing + "{" + tags + "\\fscx21\\fscy21\\bord2\\1c&HFFFFFF&\\3c&HBE621E&\\fad(18,170)}" + circle,
  ];
}

function assTrack(height, style, events) {
  return [
    "[Script Info]", "ScriptType: v4.00+", "PlayResX: " + width, "PlayResY: " + height,
    "WrapStyle: 2", "ScaledBorderAndShadow: yes", "",
    "[V4+ Styles]",
    "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
    style, "", "[Events]", "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text",
    ...events, "",
  ].join("\n");
}

async function writeTracks(scratch, captionFile, durationSeconds) {
  const touches = JSON.parse(await readFile(path.join(scratch, "touches.json"), "utf8"));
  if (!touches.length) throw Error("The recording has no visible taps");
  const font = process.platform === "win32" ? "Malgun Gothic" : "Noto Sans CJK KR";
  await mkdir(path.join(scratch, "caption-fonts"), { recursive: true });
  if (process.platform === "win32") {
    const fonts = path.join(process.env.WINDIR || "C:/Windows", "Fonts");
    await copyFile(path.join(fonts, "malgunbd.ttf"), path.join(scratch, "caption-fonts", "malgunbd.ttf"));
  }
  const touchStyle = "Style: Touch," + font + ",24,&H00FFFFFF,&H00FFFFFF,&H00FFFFFF,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1";
  const captionStyle = "Style: Caption," + font + ",54,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1";
  const cues = captionEvents(await readFile(captionFile, "utf8"), durationSeconds);
  await writeFile(path.join(scratch, "touch.ass"), assTrack(appHeight, touchStyle, touches.flatMap(touchEvents)));
  await writeFile(path.join(scratch, "captions.ass"), assTrack(captionHeight, captionStyle, cues));
}

export async function encode(scratch, evidence, captionFile = defaultCaptions, durationSeconds = 55) {
  if (!Number.isInteger(durationSeconds) || durationSeconds < 7) throw Error("Invalid film duration");
  const frames = (await readdir(scratch)).filter((name) => /^frame-\d{4}\.jpg$/.test(name)).sort();
  if (frames.length !== fps * durationSeconds || frames.some((name, i) => name !== "frame-" + String(i).padStart(4, "0") + ".jpg"))
    throw new Error("A frame is missing from the recording");
  await writeTracks(scratch, captionFile, durationSeconds);
  const duration = String(durationSeconds), suffix = duration + "s.mp4";
  const screen = path.join(evidence, "ITGO-phone-screen-" + suffix);
  const captions = path.join(evidence, "ITGO-caption-strip-" + suffix);
  const main = path.join(evidence, "ITGO-" + suffix);
  const ending = path.join(evidence, "ITGO-last-7s.mp4");
  const options = { cwd: scratch, maxBuffer: 4 * 1024 * 1024, windowsHide: true };
  const convert = (args) => run(ffmpeg.path, ["-y", "-hide_banner", "-loglevel", "error", ...args], options);
  const credits = "여행 사진: 부산광역시 (공공누리 제1유형), lumoplank (CC0 1.0), travel oriented (CC BY-SA 2.0). 크기 조정 및 WebP 변환. https://github.com/ITGO-Project/ITGO/blob/main/evidence/README.md#사진-크레디트";
  const video = ["-an", "-c:v", "libx264", "-preset", "fast", "-crf", "17", "-pix_fmt", "yuv420p",
    "-g", "24", "-keyint_min", "24", "-sc_threshold", "0", "-metadata", "comment=" + credits, "-movflags", "+faststart"];
  // Render each Figma layer on its own canvas. Only the touch track can draw on the app.
  await convert(["-framerate", String(fps), "-i", "frame-%04d.jpg", "-vf",
    "setsar=1,fps=24,ass=touch.ass:fontsdir=caption-fonts", "-t", duration, ...video, screen]);
  await convert(["-f", "lavfi", "-i", "color=c=0x182436:s=" + width + "x" + captionHeight + ":r=24:d=" + duration,
    "-vf", "ass=captions.ass:fontsdir=caption-fonts", "-t", duration, ...video, captions]);
  await convert(["-i", screen, "-i", captions, "-filter_complex",
    "[0:v]pad=iw:ih+" + gutter + ":0:0:0xE3E9F1[app];[app][1:v]vstack=inputs=2[full]",
    "-map", "[full]", "-t", duration, ...video, main]);
  await convert(["-ss", String(durationSeconds - 7), "-i", main, "-t", "7", ...video, ending]);
  for (const [second, file] of [[Math.min(25, durationSeconds - 1), "poster.png"], [durationSeconds - 5, "screens/closing.png"]]) {
    await convert(["-ss", String(second), "-i", main, "-frames:v", "1", path.join(evidence, file)]);
  }
  const fullHeight = appHeight + gutter + captionHeight;
  for (const [file, height, length] of [[screen, appHeight, durationSeconds], [captions, captionHeight, durationSeconds],
      [main, fullHeight, durationSeconds], [ending, fullHeight, 7]]) {
    const { stderr } = await run(ffmpeg.path, ["-hide_banner", "-i", file, "-f", "null", "-"], options);
    if (!stderr.includes(width + "x" + height) || !stderr.includes("Duration: " + timestamp(length).padStart(11, "0")))
      throw new Error("Unexpected movie dimensions or duration: " + path.basename(file));
  }
}
