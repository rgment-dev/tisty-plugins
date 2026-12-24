import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asked, askedOnce, folderOf, ofTag, TISTY, wanted } from "./wanted.mjs";

export const RESULTS = "results";
const FILES = ["manifest.json", "source.json"];
const MOST_OPEN = 10;
const ONE = /^community-plugins\/([a-z0-9-]{1,39})\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(?:manifest|source)\.json$/;

export const rules = () => readFileSync(new URL("../tisty.commit", import.meta.url), "utf8").trim();

export function proposing(files) {
  const found = files.map(({ status, path }) => (["added", "modified"].includes(status) ? ONE.exec(path) : null));
  const [, account, id] = found[0] ?? [];
  return id && found.length <= FILES.length && found.every((one) => one?.[1] === account && one[2] === id) ? { account, id } : null;
}

export function file(repository, path, ref) {
  const at = `repos/${repository}/contents/${path}?ref=${ref}`;
  const said = spawnSync("gh", ["api", "--method=GET", at, "--header", "Accept: application/vnd.github.raw+json"], { maxBuffer: 16 << 20 });
  if (said.status === 0) return said.stdout;
  if (/HTTP 404/.test(String(said.stderr))) return null;
  throw new Error(String(said.stderr).trim());
}

export function proposed({ account, id }, head) {
  const where = folderOf({ account, id });
  if (!ONE.test(`${where}/source.json`)) throw new Error(`${account}/${id} is not an account and an id`);
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error(`${head} is not a whole commit`);
  const at = mkdtempSync(join(tmpdir(), "proposed-"));
  try {
    const folder = join(at, where);
    mkdirSync(folder, { recursive: true });
    const bytes = FILES.map((name) => {
      const said = file(TISTY, `${where}/${name}`, head);
      if (said === null) throw new Error(`${id}: it has no ${name}`);
      writeFileSync(join(folder, name), said);
      return said;
    });
    const { found, wrong } = wanted(at);
    if (found.length === 0) throw new Error(wrong[0]);
    return { ...found[0], manifest: createHash("sha256").update(bytes[0]).digest("hex") };
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
}

export const resultAt = ({ id, manifest, commit, repositoryId, accountId }) => `${id}/${manifest}-${commit}-${repositoryId}-${accountId}.json`;

export function owner(one, ref) {
  const { id, version, repositoryId, accountId } = one;
  const said = file(TISTY, `${folderOf(one)}/source.json`, ref);
  if (said !== null) {
    const was = JSON.parse(said);
    return was.repositoryId === repositoryId && was.accountId === accountId ? "same" : "changed";
  }
  const before = asked(`git/matching-refs/tags/${id}-v`, ".[].ref").map((ref) => ofTag(ref.slice("refs/tags/".length)));
  return before.some((one) => one?.id === id && one.version !== version) ? "changed" : "new";
}

export const touched = (number) =>
  askedOnce(`pulls/${number}/files?per_page=${FILES.length + 1}`, '.[] | "\\(.status) \\(.filename)"', TISTY).map((line) => {
    const cut = line.indexOf(" ");
    return { status: line.slice(0, cut), path: line.slice(cut + 1) };
  });

export function told(one) {
  const said = file(process.env.GITHUB_REPOSITORY, resultAt(one), RESULTS);
  return said && JSON.parse(said);
}

export function open(trusted) {
  const OLDEST = "pulls?state=open&base=main&sort=created&direction=asc&per_page=100";
  const EACH = '.[] | select(.draft | not) | "\\(.number) \\(.head.sha) \\(.user.id)"';
  const [found, seen] = [[], new Map()];
  for (const line of asked(OLDEST, EACH, TISTY)) {
    const [number, head, author] = line.split(" ");
    seen.set(author, (seen.get(author) ?? 0) + 1);
    if (author !== trusted && seen.get(author) > MOST_OPEN) continue;
    try {
      const one = proposing(touched(number));
      if (one) found.push({ number, head, author, ...one });
    } catch (error) {
      warned(number, error);
    }
  }
  return found;
}

export const warned = (number, error) => console.log(`::warning::pull request ${number}: ${error.message.replaceAll(/\s+/g, " ")}`);

const parts = (version) => {
  const at = version.indexOf("-");
  const [core, pre] = at < 0 ? [version, ""] : [version.slice(0, at), version.slice(at + 1)];
  return { core: core.split(".").map(BigInt), pre: pre ? pre.split(".") : [] };
};
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const NUMBER = /^\d+$/;

export function compared(one, other) {
  const [a, b] = [parts(one), parts(other)];
  const core = a.core.map((it, at) => order(it, b.core[at])).find(Boolean);
  if (core) return core;
  if (a.pre.length === 0 || b.pre.length === 0) return order(b.pre.length, a.pre.length);
  for (const [at, it] of a.pre.entries()) {
    const that = b.pre[at];
    if (that === undefined) return 1;
    if (it === that) continue;
    const numbers = [it, that].map((word) => NUMBER.test(word));
    if (numbers[0] !== numbers[1]) return numbers[0] ? -1 : 1;
    const said = numbers[0] ? order(BigInt(it), BigInt(that)) : order(it, that);
    if (said) return said;
  }
  return order(a.pre.length, b.pre.length);
}
