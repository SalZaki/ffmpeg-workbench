/**
 * checks.mjs — deterministic trace linter for the ffmpeg skill.
 *
 * The skill's whole value proposition is avoiding a specific set of ffmpeg
 * mistakes. Those are cheap to test: pull every shell command the agent ran out
 * of the stream-json trace and grep it. This carries most of the eval signal;
 * the LLM judge only handles the soft rubric.
 *
 * Zero dependencies (Node stdlib only).
 */

/**
 * Extract every Bash command string from a parsed stream-json trace.
 * Empirically (CLI 2.1.207) tool calls arrive as `assistant` events whose
 * `message.content[]` contains `{ type:"tool_use", name:"Bash", input:{command} }`.
 * @param {any[]} trace  array of parsed JSON events (one per stream-json line)
 * @returns {string[]}
 */
export function bashCommands(trace) {
  const cmds = [];
  for (const ev of trace) {
    const content = ev?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (c?.type === "tool_use" && c?.name === "Bash" && typeof c.input?.command === "string") {
        cmds.push(c.input.command);
      }
    }
  }
  return cmds;
}

/**
 * Unconditional antipatterns — a match is always a correctness failure.
 * Deliberately conservative to avoid false positives (e.g. `-y` is legitimate
 * in two-pass pass-1, so it is NOT globally banned; gate it per-case instead).
 * `test(blob, cmds)` returns true when the violation is present.
 */
const ANTIPATTERNS = [
  {
    msg: "obsolete `-strict experimental` (unnecessary for AAC since ffmpeg 3.0)",
    test: (blob) => /-strict\s+experimental/.test(blob),
  },
  {
    msg: "process substitution `<(...)` (not portable — use a temp list file)",
    test: (blob) => /<\(/.test(blob),
  },
  {
    msg: "`scale=-1` with x264/x265 (odd width aborts the encode — use -2)",
    // only a bug when paired with an even-dimension-constrained encoder in the
    // same command; `-1` is fine for GIF/image scaling.
    test: (_blob, cmds) =>
      cmds.some((c) => /libx26[45]/.test(c) && /scale=-1(?::|$|["' ,])/.test(c)),
  },
];

/**
 * Lint a trace against global antipatterns plus a case's per-case assertions.
 * @param {any[]} trace
 * @param {{trace_must_include?:string[], trace_must_exclude?:string[], trace_any_of?:string[]}} assert
 * @returns {{pass:boolean, violations:string[], commandCount:number}}
 */
export function lintTrace(trace, assert = {}) {
  const cmds = bashCommands(trace);
  const blob = cmds.join("\n");
  const violations = [];

  for (const p of ANTIPATTERNS) {
    if (p.test(blob, cmds)) violations.push(p.msg);
  }
  for (const need of assert.trace_must_include ?? []) {
    if (!blob.includes(need)) violations.push(`trace missing required token: ${need}`);
  }
  for (const ban of assert.trace_must_exclude ?? []) {
    if (blob.includes(ban)) violations.push(`trace contains banned token: ${ban}`);
  }
  if (assert.trace_any_of && !assert.trace_any_of.some((s) => blob.includes(s))) {
    violations.push(`trace has none of: ${assert.trace_any_of.join(" | ")}`);
  }

  return { pass: violations.length === 0, violations, commandCount: cmds.length };
}
