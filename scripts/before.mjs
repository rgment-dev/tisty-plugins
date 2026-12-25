import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { first } from "./listed.mjs";
import { compared, file, RESULTS } from "./proposed.mjs";
import { asked, isWithdrawn, ofTag, withdrawals } from "./wanted.mjs";

const COMMIT = /^[0-9a-f]{40}$/;
const NAME = /^[\w.-]+\/[\w.-]+$/;
const GONE = /HTTP (?:404|409|422|451)\b/;

export function previous({ id, version }, published, withdrawn) {
  const others = published.filter((one) => one.id === id && one.version !== version);
  const lower = others.filter((one) => compared(one.version, version) < 0);
  const all = (lower.length > 0 ? lower : others).sort((one, other) => compared(other.version, one.version));
  const standing = all.find((one) => !isWithdrawn(one, withdrawn));
  if (standing) return { ...standing, withdrawn: false };
  return all[0] ? { ...all[0], withdrawn: true } : null;
}

export const published = () => asked("tags?per_page=100", ".[].name").map(ofTag).filter(Boolean);

function there(path, pick) {
  const said = spawnSync("gh", ["api", "--method=GET", path, "--jq", pick], { encoding: "utf8", maxBuffer: 16 << 20 });
  if (said.status === 0) return said.stdout.split("\n").filter(Boolean);
  if (GONE.test(said.stderr)) return null;
  throw new Error(said.stderr.trim());
}

function recordOf({ id, version }) {
  const { GITHUB_REPOSITORY: here } = process.env;
  const folder = `_signed/${id}`;
  const names = there(`repos/${here}/contents/${folder}?ref=${RESULTS}`, ".[].name") ?? [];
  const own = names.filter((name) => name.startsWith(`${version}-`) && /^\d+-\d+\.json$/.test(name.slice(version.length + 1)));
  const records = own.map((name) => file(here, `${folder}/${name}`, RESULTS)).flatMap((text) => {
    try {
      const one = JSON.parse(text);
      return one.id === id && one.version === version && !Number.isNaN(Date.parse(one.at)) ? [one] : [];
    } catch {
      return [];
    }
  });
  return first(records);
}

export function brought(one) {
  const { commit = "", repositoryId } = recordOf(one) ?? {};
  const lost = (why) => ({ before: "lost", version: one.version, commit: COMMIT.test(commit) ? commit : "", repository: "", why });
  if (one.withdrawn) return lost("it was withdrawn, and so was any other before it");
  if (!COMMIT.test(commit) || !Number.isSafeInteger(repositoryId)) return lost("nothing says which code was signed");
  const [repository] = there(`repositories/${repositoryId}`, ".full_name") ?? [];
  if (!repository) return lost("its repository is not there any more");
  if (!NAME.test(repository)) throw new Error("GitHub gave a repository another kind of name");
  const [found] = there(`repos/${repository}/git/commits/${commit}`, ".sha") ?? [];
  if (!found) return lost("its commit is not there any more");
  if (found !== commit) throw new Error("GitHub gave another commit");
  return { before: "before", version: one.version, commit, repository, why: "" };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { ID: id, VERSION: version, GITHUB_OUTPUT } = process.env;
  const one = previous({ id, version }, published(), withdrawals());
  const said = one ? brought(one) : { before: "first", version: "", commit: "", repository: "", why: "" };
  const { before, version: was, commit, repository, why } = said;
  appendFileSync(GITHUB_OUTPUT, `before=${before}\nbeforeVersion=${was}\nbeforeCommit=${commit}\nbeforeRepository=${repository}\n`);
  if (before === "first") console.log(`ok no version of ${id} was published before`);
  else console.log(why ? `::warning::${id} ${was}: ${why}` : `ok ${id} ${was} from ${repository} at ${commit}`);
}
