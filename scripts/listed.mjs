import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = /^[A-Za-z0-9-]{1,39}$/;

function read(path) {
  try {
    const one = JSON.parse(readFileSync(path, "utf8"));
    return Number.isNaN(Date.parse(one.at)) ? [] : [one];
  } catch {
    return [];
  }
}

export function first(records) {
  const signed = records.filter((one) => one.again === false).sort((one, other) => Date.parse(one.at) - Date.parse(other.at));
  return signed[0] ?? null;
}

function nameOf(accountId, folder) {
  const said = spawnSync("gh", ["api", "--method=GET", `user/${Number(accountId)}`, "--jq", ".login"], { encoding: "utf8" });
  const name = said.status === 0 ? said.stdout.trim() : "";
  return NAME.test(name) ? name : folder;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  const names = readdirSync(folder);
  const known = new Map();
  for (const zip of names.filter((one) => one.endsWith(".zip"))) {
    const start = `${zip.slice(0, -".zip".length)}.signed-`;
    const one = first(names.filter((name) => name.startsWith(start)).flatMap((name) => read(join(folder, name))));
    if (!one) {
      console.error(`::warning::nothing says who signed ${zip}`);
      continue;
    }
    if (!known.has(one.accountId)) known.set(one.accountId, nameOf(one.accountId, one.account));
    writeFileSync(join(folder, `${zip}.listed.json`), JSON.stringify({ author: known.get(one.accountId), on: new Date(one.at).toISOString().slice(0, 10) }));
  }
}
