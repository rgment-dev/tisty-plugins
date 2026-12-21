import { appendFileSync } from "node:fs";
import { compared, file, proposed, TISTY } from "./proposed.mjs";
import { asked, holds, isWithdrawn, tagOf, withdrawals } from "./wanted.mjs";

// What a pull request proposes, and whether it can be a version at all before anything of it is built.
//   ID, HEAD and GITHUB_REPOSITORY in the environment
const { ID: id, HEAD: head } = process.env;
const one = proposed(id, head);

function refused() {
  const no = (said) => ({ verdict: "failed", said });
  if (isWithdrawn(one, withdrawals())) return no("that version was withdrawn");
  if (asked(`git/matching-refs/tags/${tagOf(one)}`, ".[].ref").includes(`refs/tags/${tagOf(one)}`)) {
    return no("that version was published already: a change needs a new one");
  }
  const merged = file(TISTY, `community-plugins/${id}/manifest.json`, "main");
  if (merged && compared(one.version, JSON.parse(merged).version) <= 0) {
    return no("its version has to be higher than the one Tisty already names");
  }
  try {
    if (!holds(`https://github.com/${one.repository}.git`, one.commit)) {
      return no("no branch or tag of its repository has that commit");
    }
  } catch (error) {
    console.error(error.message);
    return { verdict: "unfinished", said: "its repository could not be read" };
  }
  return { verdict: "", said: "" };
}

const { verdict, said } = refused();
for (const [name, value] of Object.entries({ ...one, verdict, said })) {
  appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}
console.log(verdict ? `${verdict}: ${said}` : `ok ${id} ${one.version} from ${one.repository} at ${one.commit}`);
