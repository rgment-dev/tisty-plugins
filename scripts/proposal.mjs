import { appendFileSync } from "node:fs";
import { placed } from "./officials.mjs";
import { compared, file, owner, proposed } from "./proposed.mjs";
import { asked, elsewhere, estranged, folderOf, isWithdrawn, TISTY, tagOf, withdrawals } from "./wanted.mjs";

const { ACCOUNT: account, ID: id, HEAD: head } = process.env;
const one = proposed({ account, id }, head);
const { official, why: foreign } = placed(one);

function refused() {
  const no = (said) => ({ verdict: "failed", said });
  if (foreign) return no(foreign);
  if (isWithdrawn(one, withdrawals())) return no("that version was withdrawn");
  if (asked(`git/matching-refs/tags/${tagOf(one)}`, ".[].ref").includes(`refs/tags/${tagOf(one)}`)) {
    return no("that version was published already: a change needs a new one");
  }
  const taken = elsewhere(one);
  if (taken) return no(taken);
  const merged = file(TISTY, `${folderOf(one)}/manifest.json`, "main");
  if (merged && compared(one.version, JSON.parse(merged).version) <= 0) {
    return no("its version has to be higher than the one Tisty already names");
  }
  try {
    const why = estranged(one);
    if (why) return no(why);
  } catch (error) {
    console.error(error.message);
    return { verdict: "unfinished", said: "its repository could not be read" };
  }
  return { verdict: "", said: "" };
}

const { verdict, said } = refused();
for (const [name, value] of Object.entries({ ...one, owner: owner(one, "main"), official, verdict, said })) {
  appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}
console.log(verdict ? `${verdict}: ${said}` : `ok ${id} ${one.version} from ${one.repository} at ${one.commit}`);
