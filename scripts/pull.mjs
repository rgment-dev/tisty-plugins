import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { TISTY } from "./wanted.mjs";

const { PULL: number, HEAD: head, GITHUB_OUTPUT } = process.env;
if (!/^[1-9]\d*$/.test(number)) throw new Error("name a pull request by its number");

const said = spawnSync("gh", ["api", "--method=GET", `repos/${TISTY}/pulls/${number}`], { encoding: "utf8", maxBuffer: 16 << 20 });
if (said.status !== 0) throw new Error("GitHub did not give the pull request");
const { body, head: last } = JSON.parse(said.stdout);
if (last.sha !== head) throw new Error("the pull request has another commit now, which has a check of its own");
if (body !== null && typeof body !== "string") throw new Error("GitHub gave a pull request of another shape");

const bytes = Buffer.from(body ?? "");
writeFileSync(process.argv[2], bytes);
appendFileSync(GITHUB_OUTPUT, `pull=${createHash("sha256").update(bytes).digest("hex")}\n`);
console.log(`ok ${bytes.length} bytes`);
