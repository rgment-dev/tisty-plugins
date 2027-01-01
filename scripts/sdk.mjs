import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { tagged, TISTY } from "./wanted.mjs";

const TEMPLATE = "npm/create-plugin/template";
const FLOW = ".github/workflows/check.yml";
const PINNED = readFileSync(new URL("../tisty.commit", import.meta.url), "utf8").trim();
const FLOW_AT = `https://github.com/${TISTY}/blob/${PINNED}/${TEMPLATE}/${FLOW}`;
const LEADS = "api.d.ts";
const CHECK = "node sdk/check.mjs";
const BESIDE = ["precheck", "postcheck"];
const ONE_AND_PLAIN = ["sdk", "package.json", "package-lock.json", ".npmrc"];
const ACTION = /^(?<uses> *- uses: (?<repository>[\w.-]+\/[\w.-]+)[\w./-]*)@(?<commit>[0-9a-f]{40}) # v(?<version>\d+\.\d+\.\d+)$/;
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
  const packed = git("archive", "FETCH_HEAD", TEMPLATE);
  if (packed.status !== 0) return null;
  const at = mkdtempSync(join(tmpdir(), "sdk-"));
  spawnSync("tar", ["-x", "-C", at], { input: packed.stdout });
  return at;
}

function apartFromAll(tisty, source, judged, apart) {
  const changed = apart(join(tisty, TEMPLATE));
  if (changed.length === 0) return [];
  const api = saidBy(join(source, "sdk"));
  const others = [/^\d+\.\d+\.\d+$/.test(api) && `refs/tags/plugin-api-v${api}`, /^[0-9a-f]{40}$/.test(judged) && judged];
  for (const ref of others.filter(Boolean)) {
    const at = broughtFrom(tisty, ref);
    if (!at) continue;
    try {
      if (apart(join(at, TEMPLATE)).length === 0) return [];
    } finally {
      rmSync(at, { recursive: true, force: true });
    }
  }
  return changed;
}

export async function foreign(tisty, source, judged = "") {
  const { askedBy, KIT, leadTo, printOf, printsOf, typesFor } = await import(pathToFileURL(join(tisty, TEMPLATE, "sdk/kit.mjs")));
  const mine = join(source, "sdk");
  const missing = [KIT, "rules.json"].filter((name) => !existsSync(join(mine, name)));
  if (missing.length > 0) return missing.map((name) => `sdk/${name} is missing: run npm run update`);
  const prints = (kit) => ({ ...printsOf(kit), [KIT]: printOf(readFileSync(join(kit, KIT), "utf8")) });
  const hidden = readdirSync(mine, { recursive: true, withFileTypes: true }).filter((one) => one.name.startsWith(".") && !(one.isFile() && LEFT_BY_A_SYSTEM.has(one.name)));
  if (hidden.length > 0) return hidden.map((one) => `sdk/${relative(mine, join(one.parentPath, one.name)).replaceAll("\\", "/")} is not Tisty's`);
  const own = prints(mine);
  const apart = (template) => {
    const kit = join(template, "sdk");
    const theirs = prints(kit);
    const types = typesFor(kit, askedBy(mine));
    if (types !== LEADS && own[LEADS] === printOf(leadTo(types))) theirs[LEADS] = own[LEADS];
    return [...new Set([...Object.keys(own), ...Object.keys(theirs)])].filter((name) => own[name] !== theirs[name]).sort();
  };
  return apartFromAll(tisty, source, judged, apart).map((name) => `sdk/${name} is not as Tisty published it: run npm run update`);
}

function isBumped(line, theirs) {
  const [own, other] = [line, theirs].map((one) => ACTION.exec(one)?.groups);
  return own !== undefined && own.uses === other?.uses && tagged(`https://github.com/${own.repository}.git`, own.version) === own.commit;
}

function isSameFlow(own, theirs) {
  const [mine, others] = [own, theirs].map((text) => text.replaceAll("\r\n", "\n").split("\n"));
  return mine.length === others.length && mine.every((line, at) => line === others[at] || isBumped(line, others[at]));
}

export function unlikeFlow(tisty, source, judged = "") {
  if (!existsSync(join(source, FLOW))) return [`${FLOW} is missing: take ${FLOW_AT}`];
  const own = readFileSync(join(source, FLOW), "utf8");
  const apart = (template) => (existsSync(join(template, FLOW)) && isSameFlow(own, readFileSync(join(template, FLOW), "utf8")) ? [] : [FLOW]);
  return apartFromAll(tisty, source, judged, apart).map(
    (name) => `${name} is not as Tisty published it: take ${FLOW_AT}, change only the version of an action, with the commit of its tag, and put what is yours in another workflow`,
  );
}

export function unlikeCheck(npm, files, official = false) {
  const scripts = npm.scripts ?? {};
  const isOwn = scripts.check === CHECK || (official && scripts.check === `${CHECK} --official`);
  const alike = (name) => name.normalize("NFKC").toLowerCase();
  return [
    ...(isOwn ? [] : [`the check script of package.json is not "${CHECK}": write it so`]),
    ...BESIDE.filter((name) => Object.hasOwn(scripts, name)).map((name) => `package.json has a ${name} script, which runs beside check: take it out`),
    ...files.filter((name) => alike(name) === "node_modules").map((name) => `the repository has ${name}, which npm ci makes: take it out`),
    ...files
      .filter((name) => !ONE_AND_PLAIN.includes(name) && ONE_AND_PLAIN.includes(alike(name)))
      .map((name) => `the repository has ${name}, which Windows and macOS take for ${alike(name)}: take it out`),
  ];
}
