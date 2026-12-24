import { existsSync, readFileSync } from "node:fs";
import { keep } from "./kept.mjs";
import { resultAt, rules, told } from "./proposed.mjs";
import { together } from "./report.mjs";
import { isWithdrawn, withdrawals } from "./wanted.mjs";

const { ID: id, VERSION: version, COMMIT: commit, MANIFEST: manifest, OWNER: owner, VERDICT, SAID, RUN: run, REPOSITORY_ID, ACCOUNT_ID } = process.env;

const source = { name: "source", verdict: VERDICT || "passed", said: SAID || "", what: "The version is new, and its tag in the author's repository names the commit" };
const came = existsSync(process.argv[2]) ? JSON.parse(readFileSync(process.argv[2], "utf8")) : { checks: [] };
const result = {
  v: 1,
  id,
  version,
  manifest,
  commit,
  repositoryId: Number(REPOSITORY_ID),
  accountId: Number(ACCOUNT_ID),
  tisty: rules(),
  verdict: VERDICT || (came.checks.length > 0 ? together(came.checks) : "unfinished"),
  owner,
  class: came.class || null,
  print: came.print || null,
  size: Number(came.size) || null,
  checks: [source, ...came.checks].map(({ what, ...one }) => ({ ...one, what, url: run })),
  run,
  at: new Date().toISOString(),
};

const last = VERDICT ? told(result) : null;
if (last?.verdict === "passed" && last.tisty === result.tisty && !isWithdrawn(result, withdrawals())) {
  console.log(`it passed by the same rules, and that stands: ${SAID}`);
  process.exit(0);
}

keep(resultAt(result), `${JSON.stringify(result, null, 2)}\n`, `chore(results): ${id} ${version} ${result.verdict}`);
console.log(JSON.stringify(result, null, 2));
