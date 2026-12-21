import { appendFileSync } from "node:fs";
import { asked, holds, isWithdrawn, tagOf, wanted, withdrawals } from "./wanted.mjs";

// The run only names a plugin: what is built, and from where, is what main of Tisty says of it.
//   ID, VERSION, COMMIT and GITHUB_REPOSITORY in the environment; resolve.mjs <tisty>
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
if (one.kind === "community" && !holds(`https://github.com/${one.repository}.git`, commit)) {
  stop(`no branch or tag of ${one.repository} has the commit ${commit}`);
}
// A tag outlives a release that was taken down, so a version is published once and never again.
if (asked("git/matching-refs/tags/" + tagOf(one), ".[].ref").includes(`refs/tags/${tagOf(one)}`)) {
  stop(`${id} ${version} was published already: a change needs a new version`);
}
for (const field of ["kind", "repository", "path"]) appendFileSync(process.env.GITHUB_OUTPUT, `${field}=${one[field]}\n`);
console.log(`ok ${id} ${version} from ${one.repository} at ${commit}`);
