import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const COMMUNITY = "community-plugins";
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COMMIT = /^[0-9a-f]{40}$/;
const GITHUB = /^https:\/\/github\.com\/([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/;
export const VERSION = /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}(?:-[0-9A-Za-z.-]+)?$/;

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const folders = (root) =>
  existsSync(root) ? readdirSync(root, { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name) : [];

function sane(one) {
  if (!ID.test(one.id)) throw new Error(`${one.id} is not an id`);
  if (!VERSION.test(one.version)) throw new Error(`${one.id}: ${one.version} is not a version the directory takes`);
  if (!COMMIT.test(one.commit)) throw new Error(`${one.id}: ${one.commit} is not a whole commit`);
  return one;
}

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
      const { commit, repositoryId } = json(join(at, "source.json"));
      const repository = GITHUB.exec(manifest.repository)?.[1];
      if (!repository) throw new Error(`${manifest.repository} is not a repository on GitHub`);
      if (manifest.id !== id) throw new Error(`its manifest says ${manifest.id}`);
      if (!Number.isSafeInteger(repositoryId) || repositoryId < 1) throw new Error("its source.json has no repositoryId");
      return { version: manifest.version, repository, repositoryId, commit, path: "." };
    });
  }
  return { found, wrong };
}

export function tagged(address, version) {
  const tag = `refs/tags/v${version}`;
  const said = spawnSync("git", ["ls-remote", "--", address, tag, `${tag}^{}`], {
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  if (said.status !== 0) throw new Error(said.stderr.trim());
  const refs = new Map(said.stdout.split("\n").filter(Boolean).map((line) => line.split("\t").reverse()));
  return refs.get(`${tag}^{}`) ?? refs.get(tag) ?? null;
}

export function estranged({ repository, repositoryId, version, commit }) {
  if (asked("", ".id", repository)[0] !== String(repositoryId)) return "the repository at that address is not the one its source.json names";
  if (tagged(`https://github.com/${repository}.git`, version) !== commit) return `the tag v${version} of its repository does not name that commit`;
  return "";
}

export const tagOf = ({ id, version }) => `${id}-v${version}`;
export const titleOf = ({ id, version, commit }) => `${id} ${version} ${commit}`;

export const withdrawals = () => json(new URL("../withdrawn.json", import.meta.url));

export const isWithdrawn = ({ id, version }, withdrawn) =>
  withdrawn.some((one) => one.id === id && (one.versions.includes("*") || one.versions.includes(version)));

export const askedOnce = (path, pick, repository) => asked(path, pick, repository, "--method=GET");

export function ofTag(tag) {
  return (
    [...tag.matchAll(/-v/g)]
      .map(({ index: at }) => ({ id: tag.slice(0, at), version: tag.slice(at + 2) }))
      .find(({ id, version }) => ID.test(id) && VERSION.test(version)) ?? null
  );
}

export function unmatched(withdrawn, published) {
  return withdrawn.flatMap(({ id, versions }) =>
    versions
      .filter((version) => !published.some((one) => one.id === id && (version === "*" || one.version === version)))
      .map((version) => `${id} ${version}`),
  );
}

export function asked(path, pick, repository = process.env.GITHUB_REPOSITORY, pages = "--paginate") {
  const said = spawnSync("gh", ["api", pages, `repos/${repository}${path && `/${path}`}`, "--jq", pick], {
    encoding: "utf8",
    maxBuffer: 64 << 20,
  });
  if (said.status !== 0) throw new Error(said.stderr.trim());
  return said.stdout.split("\n").filter(Boolean);
}
