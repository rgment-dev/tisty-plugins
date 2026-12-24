import { appendFileSync } from "node:fs";
import { placed } from "./officials.mjs";
import { asked, estranged, isWithdrawn, tagOf, wanted, withdrawals } from "./wanted.mjs";

const { ID: id, VERSION: version, COMMIT: commit } = process.env;
const { found, wrong } = wanted(process.argv[2]);
const one = found.find((it) => it.id === id);

const stop = (why) => {
  console.error(`x  ${why}`);
  process.exit(1);
};
if (!one) stop(wrong.find((it) => it.startsWith(`${id}: `)) ?? `Tisty names no plugin ${id}`);
if (one.version !== version || one.commit !== commit) {
  stop(`Tisty now names ${one.version} at ${one.commit}: run that one`);
}
if (isWithdrawn(one, withdrawals())) stop(`${id} ${version} was withdrawn`);
const { official, environment, why: foreign } = placed(one);
const why = foreign || estranged(one);
if (why) stop(why);
const out = asked("git/matching-refs/tags/" + tagOf(one), ".[].ref").includes(`refs/tags/${tagOf(one)}`);
const again = process.env.AGAIN === "true";
if (again && !out) stop(`${id} ${version} was never published, so there is nothing to seal again`);
if (out && !again) {
  stop(`${id} ${version} was published already: a change needs a new version`);
}
const { account, repository, repositoryId, accountId, path } = one;
for (const [field, said] of Object.entries({ account, repository, repositoryId, accountId, path, official, environment })) {
  appendFileSync(process.env.GITHUB_OUTPUT, `${field}=${said}\n`);
}
console.log(`ok ${id} ${version} from ${one.repository} at ${commit}`);
