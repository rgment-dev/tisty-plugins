import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { approvedRun, OFFICIALS, placed, unguarded } from "./officials.mjs";
import { file, owner, proposed, proposing, resultAt, told, touched } from "./proposed.mjs";
import { asked, askedOnce, elsewhere, estranged, folderOf, isWithdrawn, TISTY } from "./wanted.mjs";

const { ACCOUNT: account, ID: id, VERSION: version, COMMIT: commit, CLASS: riskiest, PRINT: print, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT } = process.env;
const ASKED_FOR = new Set(["risky", "critical"]);
const VERDICTS = new Set(["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]);

const stop = (why) => {
  console.error(`x  ${why}`);
  process.exit(1);
};
const line = (text, ...names) => Object.fromEntries(text.split(" ").map((word, at) => [names[at], word]));

const open = unguarded();
if (open) stop(open);

const manifest = createHash("sha256").update(readFileSync(process.argv[2])).digest("hex");
const folder = folderOf({ account, id });
const merged = askedOnce(`commits?sha=main&path=${folder}&per_page=1`, '.[0] | "\\(.sha) \\(.parents | length) \\(.parents[0].sha)"', TISTY)[0];
if (!merged) stop(`main of Tisty names no plugin ${account}/${id}`);
const { sha, parents, before } = line(merged, "sha", "parents", "before");
const one = proposed({ account, id }, sha);
if (one.version !== version || one.commit !== commit || one.manifest !== manifest) stop("main of Tisty names another version by now: run that one");
const last = told(one);
const same = last?.repositoryId === one.repositoryId && last?.accountId === one.accountId;
if (last?.verdict !== "passed" || !same) stop(`${resultAt(one)} does not say it passed before it was merged`);
if (last.print !== print) stop("the package built now is not the one checked before it was merged");
const { official, why: foreign } = placed(one);
const why = foreign || elsewhere(one) || estranged(one);
if (why) stop(why);

const whose = parents === "1" ? owner(one, before) : "changed";
const needed = official || ASKED_FOR.has(riskiest) || whose === "changed";
const PULL = '.[] | select(.merged_at != null and .base.ref == "main") | "\\(.number) \\(.merge_commit_sha) \\(.head.sha) \\(.user.id)"';
const pull = asked(`commits/${sha}/pulls`, PULL, TISTY)
  .map((text) => line(text, "number", "merge", "head", "author"))
  .find((it) => it.merge === sha);

function signing(flag, by, said) {
  const now = file(GITHUB_REPOSITORY, "withdrawn.json", "main");
  if (now === null) stop("main of this repository has no withdrawn.json");
  if (isWithdrawn(one, JSON.parse(now))) stop(`${id} ${version} was withdrawn`);
  const proposal = pull ? { number: Number(pull.number), author: Number(pull.author), head: pull.head, merge: sha } : { merge: sha };
  writeFileSync(process.argv[3], JSON.stringify({ proposal, approvals: by }));
  appendFileSync(process.env.GITHUB_OUTPUT, `approved=${flag}\n`);
  console.log(`ok ${said}`);
  process.exit(0);
}

if (!needed) {
  signing("", [], `${riskiest} permissions, from ${whose === "new" ? "a new plugin" : "the repository and the account it had"}: no one has to approve it`);
}
if (!pull) stop("no pull request of Tisty merged it, so nobody approved it");
const did = proposing(touched(pull.number));
if (did?.account !== account || did.id !== id) stop(`pull request ${pull.number} did more than propose ${id}`);
for (const name of ["manifest.json", "source.json"]) {
  const at = `${folder}/${name}`;
  if (!file(TISTY, at, pull.head)?.equals(file(TISTY, at, sha))) stop(`the ${name} merged is not the last one of pull request ${pull.number}`);
}

const moderators = new Set(JSON.parse(readFileSync(new URL("../moderators.json", import.meta.url), "utf8")).map((it) => String(it.id)));
const REVIEW = '.[] | "\\(.user.id) \\(.state) \\(.commit_id)"';

function reviewed(its) {
  const no = (why) => ({ why, by: [] });
  const latest = new Map(
    asked(`pulls/${pull.number}/reviews?per_page=100`, REVIEW, TISTY)
      .map((text) => line(text, "who", "state", "commit"))
      .filter((it) => VERDICTS.has(it.state))
      .map((it) => [it.who, it]),
  );
  const said = [...latest.values()].filter((it) => moderators.has(it.who) && it.who !== pull.author);
  if (said.some((it) => it.state === "CHANGES_REQUESTED")) return no(`a moderator asked for changes in pull request ${pull.number}`);
  const by = said.filter((it) => it.state === "APPROVED" && it.commit === pull.head).map(({ who }) => ({ where: "review", who: Number(who) }));
  return its || by.length > 0 ? { why: "", by } : no(`no moderator approved the last commit of pull request ${pull.number}`);
}

const its = official && pull.author === String(OFFICIALS.accountId);
const review = reviewed(its);
if (review.why) stop(review.why);
const run = official ? approvedRun({ run: GITHUB_RUN_ID, attempt: GITHUB_RUN_ATTEMPT, moderators }) : { why: "", by: [] };
if (run.why) stop(run.why);
const where = official ? `this run in ${OFFICIALS.environment}` : `pull request ${pull.number} at ${pull.head}`;
signing(official ? "--official" : "--approved", [...review.by, ...run.by], `a moderator approved ${where}`);
