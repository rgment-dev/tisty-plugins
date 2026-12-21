import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// What each check came to, in the order it is told. A check that did not run is never told as passed.
const CHECKS = {
  build: "Built from its commit, with no network after installing",
  tested: "Its unit, integration and e2e tests, on Windows and macOS, proved by its own repository",
  repeated: "The same tests, run here for a risky or critical permission",
  rules: "Tisty's rules: structure, manifest, permissions, licenses and size",
  browser: "Opened in Chromium under Tisty's isolation",
  vulnerabilities: "Known vulnerabilities (OSV-Scanner)",
  code: "Static analysis of its source (CodeQL)",
  antivirus: "Antivirus (VirusTotal)",
  scorecard: "OpenSSF Scorecard of its repository, which informs and never stops it",
  socket: "Socket",
};
const INFORMS = new Set(["scorecard", "socket"]);
const CAME = { success: "passed", failure: "failed" };
const SAID = { passed: "passed", failed: "**failed**", unfinished: "**not run**" };

/** From the `needs` of the job that tells it: what each check came to. */
export function checked(needs) {
  const came = (name) => {
    const outputs = needs[name]?.outputs ?? {};
    if (name === "socket") return { verdict: "unfinished", said: "no account yet" };
    // These end well even when the tool did not answer, so only what they left says it ran.
    if (name === "scorecard") {
      return outputs.score ? { verdict: "passed", said: `${outputs.score} of 10` } : { verdict: "unfinished" };
    }
    if (name === "antivirus" || name === "tested") return { verdict: outputs.verdict || "unfinished", said: outputs.said };
    if (name === "repeated" && needs[name]?.result === "skipped" && ["minimal", "medium"].includes(needs.rules?.outputs?.class)) {
      return { verdict: "passed", said: "not asked of its permissions" };
    }
    return { verdict: CAME[needs[name]?.result] ?? "unfinished" };
  };
  return Object.entries(CHECKS).map(([name, what]) => {
    const { verdict, said } = came(name);
    return { name, verdict, said: said || "", what };
  });
}

/** What they come to together: passed only when each one that can stop a plugin ran and passed. */
export function together(checks) {
  const held = checks.filter((one) => !INFORMS.has(one.name));
  if (held.some((one) => one.verdict === "failed")) return "failed";
  return held.length > 0 && held.every((one) => one.verdict === "passed") ? "passed" : "unfinished";
}

export function report(needs) {
  const rows = checked(needs).map(({ name, verdict, said, what }) => {
    if (name === "scorecard" && verdict === "passed") return [what, said];
    return [what, said ? `${SAID[verdict]}: ${said}` : SAID[verdict]];
  });
  return ["| Check | Result |", "| :-- | :-- |", ...rows.map((row) => `| ${row.join(" | ")} |`)].join("\n");
}

//   report.mjs <out folder>, with NEEDS
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const needs = JSON.parse(process.env.NEEDS);
  const { class: riskiest, print, size } = needs.rules?.outputs ?? {};
  mkdirSync(process.argv[2], { recursive: true });
  writeFileSync(join(process.argv[2], "report.json"), JSON.stringify({ class: riskiest, print, size, checks: checked(needs) }));
  console.log(report(needs));
}
