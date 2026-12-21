import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { file, owner, proposed, proposing, resultAt, TISTY, told, touched } from "./proposed.mjs";
import { asked, askedOnce } from "./wanted.mjs";

// Holds a merged version to how it was merged, before the key is in reach. Whatever cannot be shown stops it.
//   approved.mjs <merged manifest.json>, with ID, VERSION, COMMIT, CLASS, PRINT and GITHUB_REPOSITORY
const { ID: id, VERSION: version, COMMIT: commit, CLASS: riskiest, PRINT: print } = process.env;
const ASKED_FOR = new Set(["risky", "critical"]);
const VERDICTS = new Set(["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]);

const stop = (why) => {
  console.error(`x  ${why}`);
  process.exit(1);
};
const line = (text, ...names) => Object.fromEntries(text.split(" ").map((word, at) => [names[at], word]));

const manifest = createHash("sha256").update(readFileSync(process.argv[2])).digest("hex");
// A result never lets a version through: it can only stop one that comes out other than it was told.
const last = told({ id, manifest, commit });
if (last?.verdict !== "passed") stop(`${resultAt({ id, manifest, commit })} does not say it passed before it was merged`);
if (last.print !== print) stop("the package built now is not the one checked before it was merged");

const merged = askedOnce(`commits?sha=main&path=community-plugins/${id}&per_page=1`, '.[0] | "\\(.sha) \\(.parents | length) \\(.parents[0].sha)"', TISTY)[0];
if (!merged) stop(`main of Tisty names no plugin ${id}`);
const { sha, parents, before } = line(merged, "sha", "parents", "before");
const one = proposed(id, sha);
if (one.version !== version || one.commit !== commit || one.manifest !== manifest) stop("main of Tisty names another version by now: run that one");

const whose = parents === "1" ? owner(one, before) : "changed";
const needed = ASKED_FOR.has(riskiest) || whose === "changed";
if (!needed) {
  console.log(`ok ${riskiest} permissions, from ${whose === "new" ? "a new plugin" : "the repository it had"}: no one has to approve it`);
  process.exit(0);
}

const PULL = '.[] | select(.merged_at != null and .base.ref == "main") | "\\(.number) \\(.merge_commit_sha) \\(.head.sha) \\(.user.id)"';
const pull = asked(`commits/${sha}/pulls`, PULL, TISTY)
  .map((text) => line(text, "number", "merge", "head", "author"))
  .find((it) => it.merge === sha);
if (!pull) stop("no pull request of Tisty merged it, so nobody approved it");
if (proposing(touched(pull.number)) !== id) stop(`pull request ${pull.number} did more than propose ${id}`);
for (const name of ["manifest.json", "source.json"]) {
  const at = `community-plugins/${id}/${name}`;
  if (!file(TISTY, at, pull.head)?.equals(file(TISTY, at, sha))) stop(`the ${name} merged is not the last one of pull request ${pull.number}`);
}

const moderators = new Set(JSON.parse(readFileSync(new URL("../moderators.json", import.meta.url), "utf8")).map((it) => String(it.id)));
const REVIEW = '.[] | "\\(.user.id) \\(.state) \\(.commit_id)"';
const latest = new Map(
  asked(`pulls/${pull.number}/reviews?per_page=100`, REVIEW, TISTY)
    .map((text) => line(text, "who", "state", "commit"))
    .filter((it) => VERDICTS.has(it.state))
    .map((it) => [it.who, it]),
);
const said = [...latest.values()].filter((it) => moderators.has(it.who) && it.who !== pull.author);
if (said.some((it) => it.state === "CHANGES_REQUESTED")) stop(`a moderator asked for changes in pull request ${pull.number}`);
if (!said.some((it) => it.state === "APPROVED" && it.commit === pull.head)) {
  stop(`no moderator approved the last commit of pull request ${pull.number}`);
}
appendFileSync(process.env.GITHUB_OUTPUT, "approved=--approved\n");
console.log(`ok a moderator approved pull request ${pull.number} at ${pull.head}`);
