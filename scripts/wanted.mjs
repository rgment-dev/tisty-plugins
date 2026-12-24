import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const TISTY = "rgment-dev/Tisty";
const COMMUNITY = "community-plugins";
const ACCOUNT = /^[a-z0-9-]{1,39}$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COMMIT = /^[0-9a-f]{40}$/;
const GITHUB = /^https:\/\/github\.com\/([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/;
export const VERSION = /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}(?:-[0-9A-Za-z.-]+)?$/;

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const folders = (root) =>
  existsSync(root) ? readdirSync(root, { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name) : [];

function sane(one) {
  if (!ACCOUNT.test(one.account)) throw new Error(`${one.account} is not the folder of an account`);
  if (!ID.test(one.id)) throw new Error(`${one.id} is not an id`);
  if (!VERSION.test(one.version)) throw new Error(`${one.id}: ${one.version} is not a version the directory takes`);
  if (!COMMIT.test(one.commit)) throw new Error(`${one.id}: ${one.commit} is not a whole commit`);
  return one;
}

export const folderOf = ({ account, id }) => `${COMMUNITY}/${account}/${id}`;

const also = (all, { account, id }) => all.find((one) => one.id === id && one.account !== account)?.account;

const EACH_FOLDER = 'if .truncated then error("GitHub did not tell all of it") else .tree[] | select(.type == "tree") | .path end';
export const standing = () =>
  askedOnce(`git/trees/main:${COMMUNITY}?recursive=1`, EACH_FOLDER, TISTY).map((path) => {
    const [account, id] = path.split("/");
    return { account, id };
  });

export function elsewhere(one, all = standing()) {
  const other = also(all, one);
  return other ? `that id is in ${COMMUNITY}/${other}/ already` : "";
}

export function wanted(tisty) {
  const [found, wrong] = [[], []];
  const kept = ({ account, id }, read) => {
    try {
      found.push(sane({ account, id, ...read() }));
    } catch (error) {
      wrong.push(`${id}: ${error.message}`);
    }
  };
  const all = folders(join(tisty, COMMUNITY)).flatMap((account) => folders(join(tisty, COMMUNITY, account)).map((id) => ({ account, id })));
  for (const one of all) {
    kept(one, () => {
      const { account, id } = one;
      const other = also(all, one);
      if (other) throw new Error(`it is in the folders of ${account} and of ${other}, and an id is of one plugin`);
      const at = join(tisty, folderOf(one));
      const manifest = json(join(at, "manifest.json"));
      const { commit, repositoryId, accountId } = json(join(at, "source.json"));
      const repository = GITHUB.exec(manifest.repository)?.[1];
      if (!repository) throw new Error(`${manifest.repository} is not a repository on GitHub`);
      if (manifest.id !== id) throw new Error(`its manifest says ${manifest.id}`);
      for (const [name, number] of Object.entries({ repositoryId, accountId })) {
        if (!Number.isSafeInteger(number) || number < 1) throw new Error(`its source.json has no ${name}`);
      }
      return { version: manifest.version, repository, repositoryId, accountId, commit, path: "." };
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

export function estranged({ repository, repositoryId, accountId, version, commit }) {
  const [number, account] = asked("", '"\\(.id) \\(.owner.id)"', repository)[0].split(" ");
  if (number !== String(repositoryId)) return "the repository at that address is not the one its source.json names";
  if (account !== String(accountId)) return "its repository is not of the account its source.json names";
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
