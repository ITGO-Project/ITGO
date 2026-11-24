import path from "node:path";
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import { promisify } from "node:util";
import ffmpeg from "@ffmpeg-installer/ffmpeg";

const run = promisify(execFile);
export const fps = 12;
// Figma 06-1: a 280 × 590 display, with 34 px reserved for the device status bar.
// 350 × 695 at 2.4× captures the remaining 280 × 556 at exactly 3×.
export const captureViewport = { width: 350, height: 695 };

async function renderChrome(browser, scratch) {
  const statusBar = `<rect width="280" height="34" fill="white"/>
    <text x="26" y="25" font-family="Arial,sans-serif" font-size="13" font-weight="700">9:41</text>
    <rect x="100" y="10" width="80" height="22" rx="11"/>`;
  const bezel = `<defs><mask id="window">
      <rect width="300" height="610" fill="white"/>
      <rect x="10" y="10" width="280" height="590" rx="40" fill="black"/>
    </mask></defs>
    <g mask="url(#window)">
      <rect width="300" height="610" fill="#f4f4f4"/>
      <rect width="300" height="610" rx="50" fill="black"/>
    </g>`;
  for (const [filename, width, height, artwork] of [
    ["status.png", 280, 34, statusBar],
    ["bezel.png", 300, 610, bezel],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 3 });
    try {
      await page.setContent(`<style>*{margin:0}svg{display:block}</style>
        <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
          viewBox="0 0 ${width} ${height}">${artwork}</svg>`);
      await page.screenshot({ path: path.join(scratch, filename), omitBackground: true });
    } finally {
      await page.close();
    }
  }
}

export async function encode(browser, scratch, evidence) {
  const frames = (await readdir(scratch)).filter((name) => /^frame-\d{4}\.jpg$/.test(name)).sort();
  if (frames.length !== fps * 55 || frames.some((name, i) => name !== "frame-" + String(i).padStart(4, "0") + ".jpg"))
    throw new Error("A frame is missing from the 55-second recording");
  await renderChrome(browser, scratch);
  const main = path.join(evidence, "ITGO-55s.mp4");
  const clean = path.join(evidence, "ITGO-phone-screen-55s.mp4");
  const ending = path.join(evidence, "ITGO-last-7s.mp4");
  const options = { cwd: scratch, maxBuffer: 4 * 1024 * 1024, windowsHide: true };
  const convert = (args) => run(ffmpeg.path, ["-y", "-hide_banner", "-loglevel", "error", ...args], options);
  const credits = "여행 사진: 부산광역시 (공공누리 제1유형), lumoplank (CC0 1.0), travel oriented (CC BY-SA 2.0). 크기 조정 및 WebP 변환. https://github.com/ITGO-Project/ITGO/blob/main/evidence/README.md#사진-크레디트";
  const video = ["-an", "-c:v", "libx264", "-preset", "fast", "-crf", "17", "-pix_fmt", "yuv420p",
    "-g", "24", "-keyint_min", "24", "-sc_threshold", "0", "-metadata", "comment=" + credits, "-movflags", "+faststart"];
  const still = (name) => ["-loop", "1", "-framerate", String(fps), "-i", name];
  // The same captured pixels drive both exports. Only the standalone edition masks the corners
  // and adds the bezel. The clean edition inherits its rounded corners from the Figma frame.
  await convert([
    "-framerate", String(fps), "-i", "frame-%04d.jpg", ...still("status.png"), ...still("bezel.png"),
    "-filter_complex", [
      "[0:v]setsar=1,format=yuv420p[app]",
      "[1:v]format=yuv420p[status]",
      "[status][app]vstack=inputs=2,fps=24,split[clean][inner]",
      "[inner]pad=900:1830:30:30:black[base]",
      "[base][2:v]overlay=0:0:shortest=1,format=yuv420p[phone]",
    ].join(";"),
    "-map", "[clean]", "-t", "55", ...video, clean,
    "-map", "[phone]", "-t", "55", ...video, main,
  ]);
  await convert(["-ss", "48", "-i", main, "-t", "7", ...video, ending]);
  for (const [second, file] of [[25, "poster.png"], [50, "screens/closing.png"]]) {
    await convert(["-ss", String(second), "-i", main, "-frames:v", "1", path.join(evidence, file)]);
  }
  for (const [file, size, duration] of [[clean, "840x1770", "55.00"], [main, "900x1830", "55.00"], [ending, "900x1830", "07.00"]]) {
    const { stderr } = await run(ffmpeg.path, ["-hide_banner", "-i", file, "-f", "null", "-"], options);
    if (!stderr.includes(size) || !stderr.includes("Duration: 00:00:" + duration))
      throw new Error("Unexpected movie dimensions or duration: " + path.basename(file));
  }
}
