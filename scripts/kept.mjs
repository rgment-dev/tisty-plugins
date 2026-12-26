import { spawnSync } from "node:child_process";
import { RESULTS } from "./proposed.mjs";

const TIMES = 5;

function gh(method, path, body) {
  const at = `repos/${process.env.GITHUB_REPOSITORY}/${path}`;
  const said = spawnSync("gh", ["api", `--method=${method}`, at, ...(body ? ["--input", "-"] : [])], {
    encoding: "utf8",
    input: body && JSON.stringify(body),
    maxBuffer: 16 << 20,
  });
  if (said.status === 0) return JSON.parse(said.stdout);
  if (/HTTP 404/.test(said.stderr)) return null;
  throw new Error(said.stderr.trim());
}

function begun() {
  if (gh("GET", `git/ref/heads/${RESULTS}`)) return;
  const content = "What each proposal of a plugin came to, and who approved and signed each version. Written by the workflows, never by hand.\n";
  const { sha: tree } = gh("POST", "git/trees", { tree: [{ path: "README.md", mode: "100644", type: "blob", content }] });
  const { sha } = gh("POST", "git/commits", { message: "docs(results): say what this branch holds", tree, parents: [] });
  gh("POST", "git/refs", { ref: `refs/heads/${RESULTS}`, sha });
}

const textOf = ({ content }) => Buffer.from(content, "base64").toString("utf8");

export function keep(path, text, message, { once = false } = {}) {
  const at = `contents/${path}`;
  for (let left = TIMES; ; left -= 1) {
    let there;
    try {
      begun();
      there = gh("GET", `${at}?ref=${RESULTS}`);
      if (!once || !there) {
        const said = typeof text === "function" ? text(there && textOf(there)) : text;
        if (said === null) return;
        const content = Buffer.from(said).toString("base64");
        if (!gh("PUT", at, { branch: RESULTS, message, content, sha: there?.sha })) throw new Error("GitHub took no result");
        return;
      }
    } catch (error) {
      if (left <= 1) throw error;
      console.error(error.message);
      continue;
    }
    if (textOf(there) === text) return;
    throw new Error(`${path} is there already, and says something else`);
  }
}
