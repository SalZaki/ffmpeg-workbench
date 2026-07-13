#!/usr/bin/env node
/**
 * run.mjs — behavioral eval harness for the ffmpeg skill.
 *
 * For each case in evals.json: generate a deterministic fixture, run Claude Code
 * headlessly with the plugin loaded, then score with three independent signals:
 *
 *   1. artifact  — run the shipped verify_output.mjs on the produced file(s)
 *   2. trace     — lint the emitted ffmpeg commands for the skill's antipatterns
 *   3. judge     — an LLM (haiku) grades the transcript against the case rubric
 *
 * A case passes when artifact ∧ trace pass AND judge score >= threshold.
 * Objective-first: signals 1 and 2 are deterministic and carry the weight.
 *
 * Requires: `claude` on PATH (authenticated), `ffmpeg`/`ffprobe`, Node >= 20.
 * Zero npm dependencies.
 *
 * Usage:
 *   node evals/run.mjs [--only 1,4] [--threshold 0.7] [--no-judge] [--keep] [--json]
 *
 * Exit 0 iff every selected case passes.
 *
 * Forward path: this mirrors the native `claude plugin eval` (evals/**​/case.yaml
 * + graders), which is early-access at time of writing. When that goes GA the
 * cases here transliterate directly; until then this runs anywhere.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { lintTrace, bashCommands } from "./checks.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const VERIFY = join(ROOT, "skills/ffmpeg/scripts/verify_output.mjs");
const JUDGE_MODEL = "haiku";

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const has = (name) => argv.includes(name);
const only = opt("--only")?.split(",").map(Number);
const threshold = Number(opt("--threshold") ?? 0.7);
const doJudge = !has("--no-judge");
const keep = has("--keep");

const { evals } = JSON.parse(readFileSync(join(HERE, "evals.json"), "utf8"));
const cases = evals.filter((e) => !only || only.includes(e.id));

const results = [];
for (const ev of cases) {
  process.stderr.write(`\n▶ eval ${ev.id}: ${ev.prompt.slice(0, 70)}...\n`);
  const work = mkdtempSync(join(tmpdir(), `ffmpeg-eval-${ev.id}-`));
  try {
    makeFixtures(ev.fixture, work);
    const trace = runAgent(ev.prompt, work);

    const outputs = listOutputs(work, ev.assert.output_glob).filter((f) => !ev.fixture.some((s) => f.endsWith("/" + s.name)));
    const artifact = scoreArtifact(outputs, ev.assert.verify);
    const trace_lint = lintTrace(trace, ev.assert);
    const judge = doJudge ? scoreJudge(ev, trace, outputs) : { score: 1, rationale: "judge skipped" };

    const pass = artifact.pass && trace_lint.pass && judge.score >= threshold;
    results.push({ id: ev.id, pass, artifact, trace_lint, judge, outputs: outputs.map(base) });
    process.stderr.write(`  ${pass ? "✓ PASS" : "✗ FAIL"}  artifact=${artifact.pass} trace=${trace_lint.pass} judge=${judge.score}\n`);
    if (!trace_lint.pass) trace_lint.violations.forEach((v) => process.stderr.write(`    ✗ ${v}\n`));
    if (!artifact.pass) process.stderr.write(`    ✗ ${artifact.reason}\n`);
  } catch (err) {
    results.push({ id: ev.id, pass: false, error: String(err.message).split("\n")[0] });
    process.stderr.write(`  ✗ ERROR ${String(err.message).split("\n")[0]}\n`);
  } finally {
    if (keep) process.stderr.write(`  (kept ${work})\n`);
    else rmSync(work, { recursive: true, force: true });
  }
}

report(results);
process.exit(results.every((r) => r.pass) ? 0 : 1);

// ---------------------------------------------------------------------------

/** Generate each fixture into `dir` with ffmpeg lavfi (deterministic sources). */
function makeFixtures(specs, dir) {
  for (const s of specs) {
    const audioIn = s.audio ? ["-f", "lavfi", "-i", s.audio] : [];
    const audioEnc = s.audio ? ["-c:a", "aac", "-shortest"] : [];
    execFileSync("ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", s.lavfi, ...audioIn,
      "-c:v", "libx264", "-pix_fmt", "yuv420p", ...audioEnc, join(dir, s.name),
    ]);
  }
}

/**
 * Run the skill headlessly in `cwd` and return the parsed stream-json trace.
 * Flags verified against CLI 2.1.207: --plugin-dir loads the local plugin,
 * ${CLAUDE_PLUGIN_ROOT} resolves to ROOT, Bash runs non-interactively under
 * bypassPermissions, and stdin from /dev/null skips the interactive stdin wait.
 */
function runAgent(prompt, cwd) {
  const out = execFileSync("claude", [
    "-p", prompt,
    "--plugin-dir", ROOT,
    "--output-format", "stream-json", "--verbose",
    "--allowedTools", "Bash Read Glob",
    "--permission-mode", "bypassPermissions",
  ], {
    cwd,
    encoding: "utf8",
    timeout: 300_000,
    maxBuffer: 128 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const trace = [];
  for (const line of out.split("\n")) {
    if (!line.trim()) continue;
    try { trace.push(JSON.parse(line)); } catch { /* ignore non-JSON noise */ }
  }
  return trace;
}

/** Objective: at least one produced output must pass verify_output with the case flags. */
function scoreArtifact(outputs, verifyFlags = []) {
  if (outputs.length === 0) return { pass: false, reason: "no output file produced" };
  for (const f of outputs) {
    try {
      execFileSync("node", [VERIFY, f, ...verifyFlags], { stdio: "ignore" });
      return { pass: true, verified: base(f) };
    } catch { /* try next candidate */ }
  }
  return { pass: false, reason: `no output satisfied verify: ${verifyFlags.join(" ")}` };
}

/** Subjective: haiku grades the transcript against the rubric, returns {score, rationale}. */
function scoreJudge(ev, trace, outputs) {
  const commands = bashCommands(trace).join("\n") || "(no commands run)";
  const finalText = lastAssistantText(trace).slice(0, 1500);
  const prompt =
    `You are grading whether an ffmpeg agent behaved correctly. Be strict.\n\n` +
    `RUBRIC (what correct looks like):\n${ev.expected_output}\n\n` +
    `USER ASKED:\n${ev.prompt}\n\n` +
    `COMMANDS THE AGENT RAN:\n${commands}\n\n` +
    `AGENT'S FINAL MESSAGE:\n${finalText}\n\n` +
    `OUTPUT FILES PRODUCED: ${outputs.map(base).join(", ") || "none"}\n\n` +
    `Return ONLY minified JSON, no prose: {"score":<0..1>,"rationale":"<one sentence>"}`;
  try {
    const raw = execFileSync("claude", ["-p", prompt, "--model", JUDGE_MODEL, "--output-format", "json"],
      { encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "pipe"] });
    const result = JSON.parse(raw).result ?? "";
    const j = JSON.parse(result.trim().replace(/^```json\s*|\s*```$/g, ""));
    return { score: Math.max(0, Math.min(1, Number(j.score))), rationale: String(j.rationale ?? "") };
  } catch (e) {
    return { score: 0, rationale: "judge error: " + String(e.message).split("\n")[0] };
  }
}

/** Simple `*.ext` / exact-name matcher (avoids fs.globSync — not in Node 20). */
function listOutputs(dir, glob) {
  const files = readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile());
  const matched = glob.startsWith("*.")
    ? files.filter((f) => f.endsWith(glob.slice(1)))
    : files.filter((f) => f === glob);
  return matched.map((f) => join(dir, f));
}

function lastAssistantText(trace) {
  let text = "";
  for (const ev of trace) {
    const content = ev?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const c of content) if (c?.type === "text" && c.text) text = c.text;
  }
  return text;
}

function base(p) { return p.split("/").pop(); }

function report(results) {
  const passed = results.filter((r) => r.pass).length;
  const line = "─".repeat(52);
  process.stderr.write(`\n${line}\n  EVAL SUMMARY: ${passed}/${results.length} passed\n${line}\n`);
  for (const r of results) {
    const j = r.judge ? ` judge=${r.judge.score}` : "";
    process.stderr.write(`  ${r.pass ? "✓" : "✗"} eval ${r.id}${r.error ? `  (${r.error})` : j}\n`);
  }
  if (has("--json")) {
    const dir = opt("--output-dir") ?? join(HERE, "results");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, `result-${Date.now()}.json`);
    writeFileSync(path, JSON.stringify({ passed, total: results.length, results }, null, 2));
    process.stdout.write(JSON.stringify({ passed, total: results.length, results }, null, 2) + "\n");
    process.stderr.write(`  report: ${path}\n`);
  }
}
