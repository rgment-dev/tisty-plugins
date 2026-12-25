import { existsSync, readFileSync } from "node:fs";
import { WHAT, weighed } from "./answers.mjs";
import { keep } from "./kept.mjs";
import { lastBy, manifestAt, reasons } from "./moderator.mjs";
import { proposed, resultAt, rules, told } from "./proposed.mjs";
import { together } from "./report.mjs";
import { stopping } from "./stops.mjs";
import { askedOnce, isWithdrawn, TISTY, withdrawals } from "./wanted.mjs";

const { ID: id, VERSION: version, COMMIT: commit, MANIFEST: manifest, OWNER: owner, VERDICT, SAID, RUN: run, REPOSITORY_ID, ACCOUNT_ID, ACCOUNT: account, HEAD, AUTHOR, BEFORE, BEFORE_VERSION, BEFORE_COMMIT, PULL: pull, PULL_PRINT, RISKS_UNREAD } = process.env;

const source = { name: "source", verdict: VERDICT || "passed", said: SAID || "", what: "The version is new, and its tag in the author's repository names the commit" };
const came = existsSync(process.argv[2]) ? JSON.parse(readFileSync(process.argv[2], "utf8")) : { checks: [] };
const { risks, ...read } = weighed(process.env);
const checks = came.checks.length > 0 ? [...came.checks, { name: "risks", ...read, what: WHAT }] : [];

function asking() {
  const at = { account, id };
  const [now, before] = [manifestAt(at, HEAD), manifestAt(at, "main")];
  const said = { now, before, whose: owner, riskiest: came.class, accountId: Number(ACCOUNT_ID), author: Number(AUTHOR), risk: risks?.moderator === true };
  return reasons({ ...said, lastBy: before && lastBy(at, "main") });
}

const result = {
  v: 1,
  id,
  version,
  manifest,
  commit,
  repositoryId: Number(REPOSITORY_ID),
  accountId: Number(ACCOUNT_ID),
  proposal: Number(pull),
  tisty: rules(),
  before: BEFORE === "first" ? null : BEFORE ? { version: BEFORE_VERSION, commit: BEFORE_COMMIT, lost: BEFORE !== "before" } : undefined,
  pull: PULL_PRINT || null,
  verdict: VERDICT || (checks.length > 0 ? together(checks) : "unfinished"),
  owner,
  class: came.class || null,
  moderator: came.class ? asking() : null,
  risks,
  unread: RISKS_UNREAD === "true",
  notices: came.notices ?? null,
  print: came.print || null,
  size: Number(came.size) || null,
  checks: [source, ...checks].map(({ what, ...one }) => ({ ...one, what, url: run })),
  run,
  at: new Date().toISOString(),
};

function isMerged() {
  if (!manifestAt({ account, id }, "main")) return false;
  const main = askedOnce("commits/main", ".sha", TISTY)[0];
  return resultAt({ ...proposed({ account, id }, main), proposal: result.proposal }) === resultAt(result);
}

const last = told(result);
if (last?.verdict === "passed" && isMerged()) {
  console.log("it passed and is in main of Tisty, and that stands");
  process.exit(0);
}
if (VERDICT && last?.verdict === "passed" && last.tisty === result.tisty && !isWithdrawn(result, withdrawals())) {
  console.log(`it passed by the same rules, and that stands: ${SAID}`);
  process.exit(0);
}

stopping(result, { account, head: HEAD, author: Number(AUTHOR) });
keep(resultAt(result), `${JSON.stringify(result, null, 2)}\n`, `chore(results): ${id} ${version} ${result.verdict}`);
console.log(JSON.stringify(result, null, 2));
