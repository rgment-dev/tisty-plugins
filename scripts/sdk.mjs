import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { TISTY } from "./wanted.mjs";

const PLACE = "npm/create-plugin/template/sdk";
const LEFT_BY_A_SYSTEM = new Set([".DS_Store"]);

function saidBy(kit) {
  try {
    return JSON.parse(readFileSync(join(kit, "rules.json"), "utf8")).api;
  } catch {
    return "";
  }
}

function broughtFrom(tisty, ref) {
  const git = (...args) => spawnSync("git", ["-C", tisty, ...args], { maxBuffer: 64 << 20, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  if (git("fetch", "--quiet", "--depth", "1", `https://github.com/${TISTY}.git`, ref).status !== 0) return null;
  const packed = git("archive", "FETCH_HEAD", PLACE);
  if (packed.status !== 0) return null;
  const at = mkdtempSync(join(tmpdir(), "sdk-"));
  spawnSync("tar", ["-x", "-C", at], { input: packed.stdout });
  return at;
}

export async function foreign(tisty, source, judged = "") {
  const { KIT, printOf, printsOf } = await import(pathToFileURL(join(tisty, PLACE, "kit.mjs")));
  const mine = join(source, "sdk");
  const missing = [KIT, "rules.json"].filter((name) => !existsSync(join(mine, name)));
  if (missing.length > 0) return missing.map((name) => `sdk/${name} is missing: run npm run update`);
  const prints = (kit) => ({ ...printsOf(kit), [KIT]: printOf(readFileSync(join(kit, KIT), "utf8")) });
  const hidden = readdirSync(mine, { recursive: true, withFileTypes: true }).filter((one) => one.name.startsWith(".") && !(one.isFile() && LEFT_BY_A_SYSTEM.has(one.name)));
  if (hidden.length > 0) return hidden.map((one) => `sdk/${relative(mine, join(one.parentPath, one.name)).replaceAll("\\", "/")} is not Tisty's`);
  const own = prints(mine);
  const apart = (kit) => {
    const theirs = prints(kit);
    return [...new Set([...Object.keys(own), ...Object.keys(theirs)])].filter((name) => own[name] !== theirs[name]).sort();
  };
  const changed = apart(join(tisty, PLACE));
  if (changed.length === 0) return [];
  const api = saidBy(mine);
  const others = [/^\d+\.\d+\.\d+$/.test(api) && `refs/tags/plugin-api-v${api}`, /^[0-9a-f]{40}$/.test(judged) && judged];
  for (const ref of others.filter(Boolean)) {
    const at = broughtFrom(tisty, ref);
    if (!at) continue;
    try {
      if (apart(join(at, PLACE)).length === 0) return [];
    } finally {
      rmSync(at, { recursive: true, force: true });
    }
  }
  return changed.map((name) => `sdk/${name} is not as Tisty published it: run npm run update`);
}
