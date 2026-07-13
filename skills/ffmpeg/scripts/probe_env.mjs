#!/usr/bin/env node
/**
 * probe_env.mjs — detect the real ffmpeg capabilities of this machine.
 *
 * Prints a single JSON object to stdout:
 * {
 *   ok: boolean,
 *   ffmpeg:  { found, version } ,
 *   ffprobe: { found, version },
 *   encoders: { video: {...}, audio: {...} },   // name -> boolean
 *   hwaccels: string[],
 *   install_hint: string | null                 // set when ffmpeg missing
 * }
 *
 * Zero dependencies. Exit 0 when ffmpeg+ffprobe are usable, 1 otherwise.
 */

import { execFileSync } from "node:child_process";
import { platform } from "node:os";

/** @param {string} cmd @param {string[]} args @returns {string|null} */
function run(cmd, args) {
  try {
    return execFileSync(cmd, args, {
      encoding: "utf8",
      timeout: 10_000,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    return null;
  }
}

/** @param {string|null} versionOutput */
function firstLineVersion(versionOutput) {
  if (!versionOutput) return null;
  const m = versionOutput.split("\n")[0].match(/version\s+(\S+)/i);
  return m ? m[1] : versionOutput.split("\n")[0].trim();
}

const VIDEO_ENCODERS = [
  "libx264", "libx265", "libvpx-vp9", "libaom-av1", "libsvtav1",
  "h264_videotoolbox", "hevc_videotoolbox",
  "h264_nvenc", "hevc_nvenc", "av1_nvenc",
  "h264_qsv", "hevc_qsv",
  "h264_vaapi", "hevc_vaapi",
  "gif", "png", "mjpeg",
];
const AUDIO_ENCODERS = ["aac", "libfdk_aac", "libopus", "libmp3lame", "flac", "pcm_s16le", "libvorbis"];

function installHint() {
  switch (platform()) {
    case "darwin":
      return "brew install ffmpeg";
    case "linux":
      return "sudo apt-get install -y ffmpeg   # Debian/Ubuntu — or dnf/pacman equivalent";
    case "win32":
      return "winget install Gyan.FFmpeg   # or: choco install ffmpeg";
    default:
      return "https://ffmpeg.org/download.html";
  }
}

const ffmpegVer = run("ffmpeg", ["-version"]);
const ffprobeVer = run("ffprobe", ["-version"]);

/** @type {Record<string, any>} */
const result = {
  ok: false,
  ffmpeg: { found: !!ffmpegVer, version: firstLineVersion(ffmpegVer) },
  ffprobe: { found: !!ffprobeVer, version: firstLineVersion(ffprobeVer) },
  encoders: { video: {}, audio: {} },
  hwaccels: [],
  install_hint: null,
};

if (!ffmpegVer || !ffprobeVer) {
  result.install_hint = installHint();
  console.log(JSON.stringify(result, null, 2));
  process.exit(1);
}

const encodersOut = run("ffmpeg", ["-hide_banner", "-encoders"]) ?? "";
// Encoder lines look like: " V....D libx264   H.264 / AVC ..." — match on the
// name column with word boundaries so "aac" doesn't match "aac_at" only, etc.
for (const name of VIDEO_ENCODERS) {
  result.encoders.video[name] = new RegExp(`^ [A-Z.]{6} ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s`, "m").test(encodersOut);
}
for (const name of AUDIO_ENCODERS) {
  result.encoders.audio[name] = new RegExp(`^ [A-Z.]{6} ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s`, "m").test(encodersOut);
}

const hwOut = run("ffmpeg", ["-hide_banner", "-hwaccels"]) ?? "";
result.hwaccels = hwOut
  .split("\n")
  .slice(1) // first line is the "Hardware acceleration methods:" header
  .map((l) => l.trim())
  .filter(Boolean);

result.ok = true;
console.log(JSON.stringify(result, null, 2));
process.exit(0);
