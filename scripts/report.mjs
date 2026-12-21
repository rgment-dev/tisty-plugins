import { fileURLToPath } from "node:url";

// What each check came to, in the order it is told. A check that did not run is never told as passed.
const CHECKS = {
  build: "Built from its commit, with no network after installing, and its own tests",
  rules: "Tisty's rules: structure, manifest, permissions, licenses and size",
  browser: "Opened in Chromium under Tisty's isolation",
  vulnerabilities: "Known vulnerabilities (OSV-Scanner)",
  code: "Static analysis of its source (CodeQL)",
  scorecard: "OpenSSF Scorecard of its repository, which informs and never stops it",
};
const NO_ACCOUNT = { Socket: "no account yet", VirusTotal: "no account yet" };
const SAID = { success: "passed", failure: "**failed**" };
const NOT_RUN = "**not run**";

/** From the `needs` of the job that tells it: how each job ended, and what it left. */
export function report(needs) {
  // Its job ends well even when the tool did not answer, so only a score says it ran.
  const came = (name) => {
    if (name !== "scorecard") return SAID[needs[name]?.result] ?? NOT_RUN;
    const score = needs.scorecard?.outputs?.score;
    return score ? `${score} of 10` : NOT_RUN;
  };
  const rows = [
    ...Object.entries(CHECKS).map(([name, what]) => [what, came(name)]),
    ...Object.entries(NO_ACCOUNT).map(([name, why]) => [name, `${NOT_RUN}: ${why}`]),
  ];
  return ["| Check | Result |", "| :-- | :-- |", ...rows.map((row) => `| ${row.join(" | ")} |`)].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(report(JSON.parse(process.env.NEEDS)));
}
