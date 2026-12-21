import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asked, ofTag, wanted } from "./wanted.mjs";

export const TISTY = "rgdevment/Tisty";
export const RESULTS = "results";
const FILES = ["manifest.json", "source.json"];
const ONE = /^community-plugins\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(?:manifest|source)\.json$/;

export const rules = () => readFileSync(new URL("../tisty.commit", import.meta.url), "utf8").trim();

/** The plugin a pull request proposes: null when it does anything but add or change the two files of one. */
export function proposing(files) {
  // One renamed takes another plugin's file away, and only its new name would show here.
  const ids = files.map(({ status, path }) => (["added", "modified"].includes(status) ? ONE.exec(path)?.[1] : undefined));
  return ids.length > 0 && ids.every((id) => id && id === ids[0]) ? ids[0] : null;
}

/** The bytes of a file as one commit has it; null when it is not there. */
export function file(repository, path, ref) {
  const at = `repos/${repository}/contents/${path}?ref=${ref}`;
  const said = spawnSync("gh", ["api", "--method=GET", at, "--header", "Accept: application/vnd.github.raw+json"], { maxBuffer: 16 << 20 });
  if (said.status === 0) return said.stdout;
  if (/HTTP 404/.test(String(said.stderr))) return null;
  throw new Error(String(said.stderr).trim());
}

/** What a pull request names at its last commit, held to the same as what main of Tisty names. */
export function proposed(id, head) {
  if (!ONE.test(`community-plugins/${id}/source.json`)) throw new Error(`${id} is not an id`);
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error(`${head} is not a whole commit`);
  const at = mkdtempSync(join(tmpdir(), "proposed-"));
  try {
    const folder = join(at, "community-plugins", id);
    mkdirSync(folder, { recursive: true });
    const bytes = FILES.map((name) => {
      const said = file(TISTY, `community-plugins/${id}/${name}`, head);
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

export const resultAt = ({ id, manifest, commit }) => `${id}/${manifest}-${commit}.json`;

/** Whose the plugin is, against what a commit of Tisty already names: `new`, `same`, or `changed` for another repository. */
export function owner({ id, version, repositoryId }, ref) {
  const said = file(TISTY, `community-plugins/${id}/source.json`, ref);
  if (said !== null) return JSON.parse(said).repositoryId === repositoryId ? "same" : "changed";
  // One taken out of Tisty is still on the computers that installed it, so its id is not free for the next to ask.
  const before = asked(`git/matching-refs/tags/${id}-v`, ".[].ref").map((ref) => ofTag(ref.slice("refs/tags/".length)));
  return before.some((one) => one?.id === id && one.version !== version) ? "changed" : "new";
}

/** The files a pull request of Tisty touches. */
export const touched = (number) =>
  asked(`pulls/${number}/files?per_page=100`, '.[] | "\\(.status) \\(.filename)"', TISTY).map((line) => {
    const cut = line.indexOf(" ");
    return { status: line.slice(0, cut), path: line.slice(cut + 1) };
  });

/** What was already told of it. */
export function told(one) {
  const said = file(process.env.GITHUB_REPOSITORY, resultAt(one), RESULTS);
  return said && JSON.parse(said);
}

/** The open pull requests of Tisty that propose a plugin, and nothing else. */
export function open() {
  return asked("pulls?state=open&base=main&per_page=100", '.[] | select(.draft | not) | "\\(.number) \\(.head.sha)"', TISTY)
    .map((line) => line.split(" "))
    .map(([number, head]) => ({ number, head, id: proposing(touched(number)) }))
    .filter((one) => one.id);
}

const parts = (version) => {
  const at = version.indexOf("-");
  const [core, pre] = at < 0 ? [version, ""] : [version.slice(0, at), version.slice(at + 1)];
  return { core: core.split(".").map(BigInt), pre: pre ? pre.split(".") : [] };
};
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const NUMBER = /^\d+$/;

/** Which of two versions comes first, as semver orders them. */
export function compared(one, other) {
  const [a, b] = [parts(one), parts(other)];
  const core = a.core.map((it, at) => order(it, b.core[at])).find(Boolean);
  if (core) return core;
  // With no prerelease it is the finished one, and comes last.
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
