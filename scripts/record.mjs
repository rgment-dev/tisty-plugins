import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { keep } from "./kept.mjs";
import { rules } from "./proposed.mjs";

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const [mode, ...paths] = process.argv.slice(2);

function written([facts, approval, report, seal, out]) {
  const env = process.env;
  const { id, version, sha256, size, print, class: riskiest } = json(facts);
  const { proposal, moderator, before, pull, risks, notices, approvals } = json(approval);
  const said = {
    v: 1,
    id,
    version,
    commit: env.COMMIT,
    repository: env.REPOSITORY,
    repositoryId: Number(env.REPOSITORY_ID),
    account: env.ACCOUNT,
    accountId: Number(env.ACCOUNT_ID),
    official: env.OFFICIAL === "true",
    manifest: env.MANIFEST,
    sha256,
    size,
    print,
    class: riskiest,
    key: JSON.parse(json(seal).body).by,
    rules: { tisty: rules(), here: env.GITHUB_SHA },
    checks: json(report).checks,
    proposal,
    moderator,
    before,
    pull,
    risks,
    notices,
    approvals,
    run: Number(env.GITHUB_RUN_ID),
    attempt: Number(env.GITHUB_RUN_ATTEMPT),
    again: env.AGAIN === "true",
    at: new Date().toISOString(),
  };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(said, null, 2)}\n`);
}

function kept([record]) {
  const text = readFileSync(record, "utf8");
  const { id, version, run, attempt } = JSON.parse(text);
  const path = `_signed/${id}/${version}-${run}-${attempt}.json`;
  keep(path, text, `chore(results): ${id} ${version} signed`, { once: true });
  console.log(`ok ${path}`);
}

if (mode === "write") written(paths);
else if (mode === "keep") kept(paths);
else throw new Error("record.mjs write <facts.json> <approval.json> <report.json> <seal.json> <out.json>, or keep <record.json>");
