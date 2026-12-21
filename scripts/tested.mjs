import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const WORKFLOW = "rgdevment/tisty-plugins/.github/workflows/tests.yml";
const PROVES = "https://github.com/rgdevment/tisty-plugins/tests/v1";
const HOW = "run Tisty's tests on that commit in your repository, as the template's README says";

export const subject = (repositoryId, commit) => `tisty plugin tests v1\n${repositoryId}\n${commit}\n`;

export function unproved(certificate, { repository, repositoryId, commit }, testers, on) {
  const is = (field, wanted) =>
    String(certificate[field] ?? "").toLowerCase() === wanted.toLowerCase() ? [] : [`${field} is ${certificate[field]}`];
  const signer = String(certificate.buildSignerURI ?? "");
  const tester = testers.find((it) => it.commit === certificate.buildSignerDigest);
  return [
    ...is("sourceRepositoryURI", `https://github.com/${repository}`),
    ...is("sourceRepositoryIdentifier", String(repositoryId)),
    ...is("sourceRepositoryDigest", commit),
    ...is("runnerEnvironment", "github-hosted"),
    ...is("issuer", "https://token.actions.githubusercontent.com"),
    ...(signer.startsWith(`https://github.com/${WORKFLOW}@`) ? [] : [`buildSignerURI is ${signer}`]),
    // A commit of a fork answers under this repository's name too, so the name alone says nothing.
    ...(tester ? [] : [`buildSignerDigest is ${certificate.buildSignerDigest}, which testers.json does not take`]),
    ...(tester?.until && !(on && on <= tester.until) ? [`it was signed on ${on}, and those tests were taken until ${tester.until}`] : []),
  ].join("; ");
}

const verified = (file, one, signer) =>
  spawnSync(
    "gh",
    [
      ...["attestation", "verify", file, "--repo", one.repository, "--format", "json", "--deny-self-hosted-runners"],
      ...["--predicate-type", PROVES, "--signer-workflow", WORKFLOW, "--signer-digest", signer, "--source-digest", one.commit],
    ],
    { encoding: "utf8", maxBuffer: 64 << 20 },
  );

export function proved(one, testers) {
  const at = mkdtempSync(join(tmpdir(), "tested-"));
  try {
    const file = join(at, "tisty-plugin-tests.txt");
    writeFileSync(file, subject(one.repositoryId, one.commit));
    const why = [];
    for (const { commit } of testers) {
      const said = verified(file, one, commit);
      if (said.status !== 0) {
        why.push(said.stderr?.trim().split("\n").at(-1) || String(said.error ?? "gh said nothing"));
        continue;
      }
      for (const { verificationResult } of JSON.parse(said.stdout)) {
        const { certificate } = verificationResult.signature;
        const on = verificationResult.verifiedTimestamps?.map(({ timestamp }) => new Date(timestamp).toISOString().slice(0, 10)).sort().at(-1);
        const wrong = unproved(certificate, one, testers, on);
        if (!wrong) return { proof: certificate.runInvocationURI };
        why.push(wrong);
      }
    }
    return { why: why.join("; ") || "testers.json takes no version of the tests yet" };
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { REPOSITORY: repository, REPOSITORY_ID: repositoryId, COMMIT: commit, GITHUB_OUTPUT } = process.env;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !/^[1-9]\d*$/.test(repositoryId) || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error("name a repository, its number and a commit");
  }
  const testers = JSON.parse(readFileSync(new URL("../testers.json", import.meta.url), "utf8"));
  const { proof, why } = proved({ repository, repositoryId, commit }, testers);
  const said = proof ? "" : `no proof for that commit: ${HOW}`;
  console.log(proof ? `ok proved by ${proof}` : `x  ${said}\n   ${why}`);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `verdict=${proof ? "passed" : "unfinished"}\nsaid=${said}\n`);
  process.exitCode = proof ? 0 : 1;
}
