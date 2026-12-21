import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const COMMUNITY = "community-plugins";
const OFFICIAL = "core-plugins";
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COMMIT = /^[0-9a-f]{40}$/;
const GITHUB = /^https:\/\/github\.com\/([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/;
// No build metadata: a version names a release and its file.
export const VERSION = /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}(?:-[0-9A-Za-z.-]+)?$/;

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const folders = (root) =>
  existsSync(root) ? readdirSync(root, { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name) : [];

function git(tisty, ...args) {
  const said = spawnSync("git", ["-C", tisty, ...args], { encoding: "utf8", maxBuffer: 512 << 20 });
  if (said.status !== 0) throw new Error(said.stderr?.trim() || String(said.error));
  return said.stdout.trim();
}

function sane(one) {
  if (!ID.test(one.id)) throw new Error(`${one.id} is not an id`);
  if (!VERSION.test(one.version)) throw new Error(`${one.id}: ${one.version} is not a version the directory takes`);
  if (!COMMIT.test(one.commit)) throw new Error(`${one.id}: ${one.commit} is not a whole commit`);
  return one;
}

/** Each plugin main of Tisty names, with the one commit it is built from. One that is written wrong is told apart. */
export function wanted(tisty) {
  const [found, wrong] = [[], []];
  const kept = (id, read) => {
    try {
      found.push(sane({ id, ...read() }));
    } catch (error) {
      wrong.push(`${id}: ${error.message}`);
    }
  };
  for (const id of folders(join(tisty, COMMUNITY))) {
    kept(id, () => {
      const at = join(tisty, COMMUNITY, id);
      const manifest = json(join(at, "manifest.json"));
      const { commit } = json(join(at, "source.json"));
      const repository = GITHUB.exec(manifest.repository)?.[1];
      if (!repository) throw new Error(`${manifest.repository} is not a repository on GitHub`);
      if (manifest.id !== id) throw new Error(`its manifest says ${manifest.id}`);
      return { kind: "community", version: manifest.version, repository, commit, path: "." };
    });
  }
  // An official with nothing to build yet is not one to publish.
  for (const id of folders(join(tisty, OFFICIAL)).filter((id) => existsSync(join(tisty, OFFICIAL, id, "package.json")))) {
    kept(id, () => {
      const path = `${OFFICIAL}/${id}`;
      const manifest = json(join(tisty, path, "manifest.json"));
      if (manifest.id !== id) throw new Error(`its manifest says ${manifest.id}`);
      const commit = git(tisty, "log", "-1", "--format=%H", "--", path);
      return { kind: "official", version: manifest.version, repository: "rgdevment/Tisty", commit, path };
    });
  }
  return { found, wrong };
}

/** If a branch or a tag of the repository has the commit. GitHub also serves by its hash one that only a fork has. */
export function holds(address, commit) {
  const at = mkdtempSync(join(tmpdir(), "holds-"));
  try {
    const cloned = spawnSync("git", ["clone", "--quiet", "--bare", "--filter=tree:0", address, at], { encoding: "utf8" });
    if (cloned.status !== 0) throw new Error(cloned.stderr.trim());
    return git(at, "rev-list", "--all").split("\n").includes(commit);
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
}

export const tagOf = ({ id, version }) => `${id}-v${version}`;
export const titleOf = ({ id, version, commit }) => `${id} ${version} ${commit}`;

export const withdrawals = () => json(new URL("../withdrawn.json", import.meta.url));

export const isWithdrawn = ({ id, version }, withdrawn) =>
  withdrawn.some((one) => one.id === id && (one.versions.includes("*") || one.versions.includes(version)));

/** The plugin and version a release is of, from its tag; null for one that is not of a plugin. */
export function ofTag(tag) {
  // A prerelease may hold a `-v` too, and an id never holds a dot, so at most one place splits it into both.
  return (
    [...tag.matchAll(/-v/g)]
      .map(({ index: at }) => ({ id: tag.slice(0, at), version: tag.slice(at + 2) }))
      .find(({ id, version }) => ID.test(id) && VERSION.test(version)) ?? null
  );
}

/** What withdrawn.json names that was never published: a slip there would leave on offer what someone meant to stop. */
export function unmatched(withdrawn, published) {
  return withdrawn.flatMap(({ id, versions }) =>
    versions
      .filter((version) => !published.some((one) => one.id === id && (version === "*" || one.version === version)))
      .map((version) => `${id} ${version}`),
  );
}

/** What gh answers for this repository, or another one, every page of it. */
export function asked(path, pick, repository = process.env.GITHUB_REPOSITORY) {
  const said = spawnSync("gh", ["api", "--paginate", `repos/${repository}/${path}`, "--jq", pick], {
    encoding: "utf8",
    maxBuffer: 64 << 20,
  });
  if (said.status !== 0) throw new Error(said.stderr.trim());
  return said.stdout.split("\n").filter(Boolean);
}
