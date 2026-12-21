import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { RESULTS, resultAt, rules } from "./proposed.mjs";
import { together } from "./report.mjs";

// Tells in public what the check of a pull request came to, on a branch that holds nothing else.
//   result.mjs <report.json>, with what proposal.mjs left in ID, VERSION, COMMIT, MANIFEST, OWNER, VERDICT and SAID, and RUN
const { ID: id, VERSION: version, COMMIT: commit, MANIFEST: manifest, OWNER: owner, VERDICT, SAID, RUN: run, GITHUB_REPOSITORY } = process.env;
const TIMES = 5;

const source = { name: "source", verdict: VERDICT || "passed", said: SAID || "", what: "The version is new, and its tag in the author's repository names the commit" };
// With no report the checks never got to say anything, and that is not passing.
const came = existsSync(process.argv[2]) ? JSON.parse(readFileSync(process.argv[2], "utf8")) : { checks: [] };
const result = {
  v: 1,
  id,
  version,
  manifest,
  commit,
  tisty: rules(),
  verdict: VERDICT || (came.checks.length > 0 ? together(came.checks) : "unfinished"),
  // `changed` when it leaves the repository Tisty names: that asks for a moderator whatever its permissions are.
  owner,
  class: came.class || null,
  print: came.print || null,
  size: Number(came.size) || null,
  checks: [source, ...came.checks].map(({ what, ...one }) => ({ ...one, what, url: run })),
  run,
  at: new Date().toISOString(),
};

function gh(method, path, body) {
  const said = spawnSync("gh", ["api", `--method=${method}`, `repos/${GITHUB_REPOSITORY}/${path}`, ...(body ? ["--input", "-"] : [])], {
    encoding: "utf8",
    input: body && JSON.stringify(body),
  });
  if (said.status === 0) return JSON.parse(said.stdout);
  if (/HTTP 404/.test(said.stderr)) return null;
  throw new Error(said.stderr.trim());
}

function begun() {
  if (gh("GET", `git/ref/heads/${RESULTS}`)) return;
  const content = "What each pull request that proposes a plugin in Tisty came to. Written by `proposal.yml`, never by hand.\n";
  const { sha: tree } = gh("POST", "git/trees", { tree: [{ path: "README.md", mode: "100644", type: "blob", content }] });
  const { sha } = gh("POST", "git/commits", { message: "docs(results): say what this branch holds", tree, parents: [] });
  gh("POST", "git/refs", { ref: `refs/heads/${RESULTS}`, sha });
}

const path = `contents/${resultAt(result)}`;
const content = Buffer.from(`${JSON.stringify(result, null, 2)}\n`).toString("base64");
for (let left = TIMES; ; left -= 1) {
  try {
    begun();
    const sha = gh("GET", `${path}?ref=${RESULTS}`)?.sha;
    if (!gh("PUT", path, { branch: RESULTS, message: `chore(results): ${id} ${version} ${result.verdict}`, content, sha })) {
      throw new Error("GitHub took no result");
    }
    break;
  } catch (error) {
    // Another run wrote to the branch in between.
    if (left <= 1) throw error;
    console.error(error.message);
  }
}
console.log(JSON.stringify(result, null, 2));
