import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REGISTRY = "https://registry.npmjs.org/";

export function loose(lock, files) {
  const wrong = [".npmrc", "npm-shrinkwrap.json"]
    .filter((name) => files.includes(name))
    .map((name) => `the repository has ${name}, which changes what npm installs: take it out`);
  if (!(lock.lockfileVersion >= 2)) wrong.push("package-lock.json is older than version 2: make it again with a current npm");
  for (const [at, one] of Object.entries(lock.packages ?? {})) {
    if (at === "") continue;
    if (one.link) {
      wrong.push(`${at} links to ${one.resolved}, and a plugin builds alone`);
    } else if (!(one.inBundle && !one.resolved) && !(one.resolved?.startsWith(REGISTRY) && one.integrity)) {
      wrong.push(`${at} does not come from npm's registry with its hash`);
    }
  }
  return wrong;
}

function foundFrom(at, name, there) {
  for (let from = at; ; from = from.slice(0, Math.max(0, from.lastIndexOf("/node_modules/")))) {
    const path = `${from ? `${from}/` : ""}node_modules/${name}`;
    if (there(path)) return path;
    if (!from) return null;
  }
}

export function needed(npm, installed) {
  const reached = new Set();
  const ahead = [["", npm]];
  while (ahead.length > 0) {
    const [at, one] = ahead.pop();
    const peers = Object.keys(one.peerDependencies ?? {}).filter((name) => !one.peerDependenciesMeta?.[name]?.optional);
    for (const name of [...Object.keys(one.dependencies ?? {}), ...Object.keys(one.optionalDependencies ?? {}), ...peers]) {
      const path = foundFrom(at, name, (it) => installed(it) !== null);
      if (!path || reached.has(path)) continue;
      reached.add(path);
      ahead.push([path, installed(path)]);
    }
  }
  return reached;
}

export function posing(lock, installed) {
  return Object.entries(lock.packages ?? {}).flatMap(([at, one]) => {
    const own = at.includes("node_modules/") && !one.link ? installed(at) : null;
    if (!own) return [];
    const name = one.name ?? at.slice(at.lastIndexOf("node_modules/") + "node_modules/".length);
    return own.name === name && own.version === one.version ? [] : [`${at} is ${own.name} ${own.version}, and package-lock.json says ${name} ${one.version}`];
  });
}

export function misnamed(npm, lock, installed, licences) {
  const packages = lock.packages ?? {};
  const wrong = [...needed(npm, installed)]
    .filter((at) => !packages[at] || packages[at].dev)
    .map((at) => `${at} is needed in production, and package-lock.json does not say so: make it again with npm install`);
  for (const [at, one] of Object.entries(packages)) {
    if (!at.includes("node_modules/") || one.dev || one.link) continue;
    const own = installed(at);
    if (!own) {
      if (!one.optional) wrong.push(`${at} was not installed`);
      continue;
    }
    if (!licences.has(own.license)) wrong.push(`${at} came under ${own.license ?? "no licence"}, which a plugin cannot bundle`);
    else if (own.license !== one.license) wrong.push(`${at} came under ${own.license}, and package-lock.json says ${one.license}`);
  }
  return wrong;
}

const json = (path) => JSON.parse(readFileSync(path, "utf8"));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [stage, folder, tisty] = process.argv.slice(2);
  const lock = json(join(folder, "package-lock.json"));
  let wrong;
  if (stage === "locked") {
    wrong = loose(lock, readdirSync(folder));
  } else {
    const { LICENCES } = await import(pathToFileURL(join(tisty, "npm/create-plugin/template/sdk/deps.mjs")));
    const at = (path) => join(folder, path, "package.json");
    const installed = (path) => (existsSync(at(path)) ? json(at(path)) : null);
    wrong = [...posing(lock, installed), ...misnamed(json(join(folder, "package.json")), lock, installed, LICENCES)];
  }
  for (const one of wrong) console.error(`x  ${one}`);
  process.exitCode = wrong.length > 0 ? 1 : 0;
}
