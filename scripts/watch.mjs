import { spawnSync } from "node:child_process";
import { asked, isWithdrawn, tagOf, titleOf, wanted, withdrawals } from "./wanted.mjs";

// Starts a run for each version main of Tisty names that has none yet. One that failed is not tried again by itself.
//   watch.mjs <tisty>, with GITHUB_REPOSITORY and a token that may start a workflow
const { found, wrong } = wanted(process.argv[2]);
for (const one of wrong) console.log(`::warning::${one}`);

const published = new Set(asked("tags", ".[].name"));
const tried = new Set(asked("actions/workflows/plugin.yml/runs?per_page=100", ".workflow_runs[].display_title"));
const withdrawn = withdrawals();
const fresh = found.filter((one) => !published.has(tagOf(one)) && !tried.has(titleOf(one)) && !isWithdrawn(one, withdrawn));

for (const { id, version, commit } of fresh) {
  const fields = Object.entries({ id, version, commit }).flatMap(([name, said]) => ["-f", `${name}=${said}`]);
  const { status } = spawnSync("gh", ["workflow", "run", "plugin.yml", ...fields], { stdio: "inherit" });
  if (status !== 0) process.exitCode = 1;
  else console.log(`started ${id} ${version}`);
}
console.log(`${found.length} plugins in Tisty, ${fresh.length} to publish`);
