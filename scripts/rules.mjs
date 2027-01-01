import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { asking } from "./asking.mjs";
import { foreign, unlikeCheck, unlikeFlow } from "./sdk.mjs";

const [tisty, source, built] = process.argv.slice(2, 5).map((one) => resolve(one));
const official = process.argv.slice(5).filter((one) => one === "--official");
const from = (path) => import(pathToFileURL(join(tisty, path)));
const { atOdds, misplaced, named, unmatched } = await from("npm/create-plugin/template/sdk/check.mjs");
const { behind } = await from("npm/create-plugin/template/sdk/reading.mjs");
const { amissIn, sourcesOf, unsaid } = await from("npm/create-plugin/template/sdk/deps.mjs");

const failed = [];
const step = (name, wrong) => {
  console.log(`${wrong.length > 0 ? "x " : "ok"} ${name}`);
  for (const one of wrong) console.log(`     ${one}`);
  failed.push(...wrong);
  return wrong.length === 0;
};
const done = () => {
  process.exit(failed.length > 0 ? 1 : 0);
};

if (!step("it has the structure of a plugin", misplaced(source))) done();
const json = (name) => JSON.parse(readFileSync(join(source, name), "utf8"));
const [manifest, npm, lock] = ["manifest.json", "package.json", "package-lock.json"].map(json);
const id = String(manifest.id);
step("its sdk/ is as Tisty published it", await foreign(tisty, source, process.env.JUDGED));
step("its own check is the one of Tisty's template", [
  ...unlikeFlow(tisty, source, process.env.JUDGED),
  ...unlikeCheck(npm, readdirSync(source), official.length > 0),
]);
step("manifest.json and package.json say the same", atOdds(manifest, npm));
step("it takes only what package.json names, under licences that fit, and declares what it bundles", [
  ...unsaid(id, manifest, readdirSync(source), lock),
  ...amissIn(id, npm, lock, sourcesOf(source, id), manifest.uses),
]);
step(
  "package/ carries its manifest and its licence",
  ["manifest.json", "LICENSE"]
    .filter((name) => !existsSync(join(built, name)) || !readFileSync(join(built, name)).equals(readFileSync(join(source, name))))
    .map((name) => `package/${name} is not the ${name} of the repository`),
);

const judged = spawnSync(
  "cargo",
  ["run", "-q", "--locked", "-p", "tisty-check-plugin", "--", built, ...official],
  { cwd: tisty, encoding: "utf8", maxBuffer: 64 << 20 },
);
if (!step("Tisty takes the package", judged.status === 0 ? [] : [judged.stderr.trim() || String(judged.error)])) done();
const told = JSON.parse(judged.stdout);
const codes = Object.keys(told.headers)
  .filter((path) => /\.(?:m?js|html)$/.test(path))
  .map((path) => readFileSync(join(built, path), "utf8"));
const calls = named(codes, told.methods);
step("it asks for the API that has what it calls", behind({ api: manifest.api }, calls));
step("it asks for what it uses, and uses what it asks for", unmatched(told, calls));

console.log("\nWhat it asks for:");
for (const line of asking(manifest.permissions, told.permissions)) console.log(`   ${line}`);
if (manifest.linked) console.log(`   files outside Tisty: ${manifest.linked.join(", ")}`);
done();
