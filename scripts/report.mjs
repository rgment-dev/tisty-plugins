import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CHECKS = {
  build: "Built from its commit, with no network after installing",
  tested: "The checks of its own repository on that commit, its tests among them",
  rules: "Tisty's rules: structure, manifest, permissions, licenses and size",
  vulnerabilities: "Known vulnerabilities (OSV-Scanner)",
  code: "Static analysis of its source (CodeQL)",
  antivirus: "Antivirus (VirusTotal)",
  scorecard: "OpenSSF Scorecard of its repository, which informs and never stops it",
  socket: "Socket",
};
const INFORMS = new Set(["scorecard", "socket"]);
const CAME = { success: "passed", failure: "failed" };
const SAID = { passed: "passed", failed: "**failed**", unfinished: "**not run**" };

export function checked(needs) {
  const came = (name) => {
    const outputs = needs[name]?.outputs ?? {};
    if (name === "socket") return { verdict: "unfinished", said: "no account yet" };
    if (name === "scorecard") {
      return outputs.score ? { verdict: "passed", said: `${outputs.score} of 10` } : { verdict: "unfinished" };
    }
    if (name === "antivirus" || name === "tested") return { verdict: outputs.verdict || "unfinished", said: outputs.said };
    return { verdict: CAME[needs[name]?.result] ?? "unfinished" };
  };
  return Object.entries(CHECKS).map(([name, what]) => {
    const { verdict, said } = came(name);
    return { name, verdict, said: said || "", what };
  });
}

export const holding = (checks) => checks.filter((one) => !INFORMS.has(one.name));

export function together(checks) {
  const held = holding(checks);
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const needs = JSON.parse(process.env.NEEDS);
  const { class: riskiest, print, size } = needs.rules?.outputs ?? {};
  mkdirSync(process.argv[2], { recursive: true });
  writeFileSync(join(process.argv[2], "report.json"), JSON.stringify({ class: riskiest, print, size, checks: checked(needs) }));
  console.log(report(needs));
}
