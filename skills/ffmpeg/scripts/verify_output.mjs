#!/usr/bin/env node
/**
 * verify_output.mjs — assert that a produced media file matches intent.
 *
 * Usage:
 *   node verify_output.mjs <file> [--expect-vcodec h264] [--expect-acodec aac]
 *     [--expect-width 1280] [--expect-height 720]
 *     [--expect-duration 30] [--duration-tolerance 0.5]
 *     [--expect-audio true|false] [--max-size-mb 25]
 *
 * With no expectation flags it verifies the file is readable media and
 * prints its properties. Exit 0 = all checks passed; 1 = failure.
 * Output is a single JSON object with `passed`, `checks[]`, and `properties`.
 *
 * Zero dependencies (Node stdlib only).
 */

import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";

const args = process.argv.slice(2);
const file = args[0];
if (!file || file.startsWith("--")) {
  console.error("usage: verify_output.mjs <file> [--expect-* flags]");
  process.exit(1);
}

// Linear scan: a `--flag` consumes the next token as its value unless that
// token is itself a `--flag` (then the flag is treated as a valueless boolean).
// Robust to stray tokens and reordering — never silently misaligns the parse.
/** @type {Record<string,string>} */
const flags = {};
for (let i = 1; i < args.length; i++) {
  const tok = args[i];
  if (!tok.startsWith("--")) continue;
  const next = args[i + 1];
  if (next !== undefined && !next.startsWith("--")) {
    flags[tok.slice(2)] = next;
    i++;
  } else {
    flags[tok.slice(2)] = "true";
  }
}

/** @type {{name:string, passed:boolean, expected:any, actual:any}[]} */
const checks = [];
const check = (name, passed, expected, actual) =>
  checks.push({ name, passed, expected, actual });

let probe;
try {
  const out = execFileSync(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file],
    { encoding: "utf8", timeout: 30_000 },
  );
  probe = JSON.parse(out);
} catch (e) {
  console.log(JSON.stringify({
    passed: false,
    checks: [{ name: "file_is_readable_media", passed: false, expected: "ffprobe parses file", actual: String(e.message).split("\n")[0] }],
    properties: null,
  }, null, 2));
  process.exit(1);
}

const streams = probe.streams ?? [];
const v = streams.find((s) => s.codec_type === "video" && s.disposition?.attached_pic !== 1);
const a = streams.find((s) => s.codec_type === "audio");
const duration = parseFloat(probe.format?.duration ?? v?.duration ?? "NaN");
const sizeBytes = statSync(file).size;

const properties = {
  container: probe.format?.format_name,
  duration_s: Number.isFinite(duration) ? Math.round(duration * 100) / 100 : null,
  size_mb: Math.round((sizeBytes / 1024 / 1024) * 100) / 100,
  video: v ? { codec: v.codec_name, width: v.width, height: v.height, pix_fmt: v.pix_fmt, fps: v.avg_frame_rate } : null,
  audio: a ? { codec: a.codec_name, channels: a.channels, sample_rate: a.sample_rate } : null,
};

check("file_is_readable_media", true, "ffprobe parses file", "ok");

if (flags["expect-vcodec"]) check("video_codec", v?.codec_name === flags["expect-vcodec"], flags["expect-vcodec"], v?.codec_name ?? "no video stream");
if (flags["expect-acodec"]) check("audio_codec", a?.codec_name === flags["expect-acodec"], flags["expect-acodec"], a?.codec_name ?? "no audio stream");
if (flags["expect-width"]) check("width", v?.width === Number(flags["expect-width"]), Number(flags["expect-width"]), v?.width ?? null);
if (flags["expect-height"]) check("height", v?.height === Number(flags["expect-height"]), Number(flags["expect-height"]), v?.height ?? null);

if (flags["expect-duration"]) {
  const want = Number(flags["expect-duration"]);
  const tol = Number(flags["duration-tolerance"] ?? 0.5);
  check("duration_within_tolerance",
    Number.isFinite(duration) && Math.abs(duration - want) <= tol,
    `${want}s ±${tol}s`, properties.duration_s);
}

if (flags["expect-audio"]) {
  const wantAudio = flags["expect-audio"] === "true";
  check("audio_stream_presence", !!a === wantAudio, wantAudio ? "audio present" : "no audio", a ? "audio present" : "no audio");
}

if (flags["max-size-mb"]) {
  const max = Number(flags["max-size-mb"]);
  check("size_under_limit", properties.size_mb <= max, `<= ${max} MB`, `${properties.size_mb} MB`);
}

// Even-dimension sanity for yuv420p-constrained codecs — a silent-failure classic.
// H.264/H.265 abort on odd sizes; AV1/VP9 in 4:2:0 share the constraint.
if (v && ["h264", "hevc", "av1", "vp9"].includes(v.codec_name)) {
  check("dimensions_even", v.width % 2 === 0 && v.height % 2 === 0, "width & height divisible by 2", `${v.width}x${v.height}`);
}

const passed = checks.every((c) => c.passed);
console.log(JSON.stringify({ passed, checks, properties }, null, 2));
process.exit(passed ? 0 : 1);
