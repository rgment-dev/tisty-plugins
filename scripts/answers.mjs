import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { caseAt } from "./cases.mjs";
import { lastMerged } from "./moderator.mjs";
import { toldOnceMerged } from "./proposed.mjs";
import { plain } from "./source.mjs";
import { askedOnce, TISTY } from "./wanted.mjs";

export const WHAT = "Its source and what it says of itself, by an automatic check, for a person to decide";
const PRINT = /^[0-9a-f]{64}$/;

export const seen = ({ before, risks, notices }) => createHash("sha256").update(JSON.stringify([before, risks, notices])).digest("hex");

export function weighed({ ID: id, VERSION: version, RISKS: verdict, RISKS_SAID: said, RISKS_MODERATOR: asks, RISKS_PRINT: print, RISKS_ORDERS: orders }) {
  if (verdict !== "passed" || !["true", "false"].includes(asks) || !PRINT.test(print)) return { verdict: "unfinished", said: said || "", risks: null };
  const moderator = asks === "true";
  return { verdict, said, risks: { moderator, said, print, orders, case: moderator ? caseAt({ id, version }) : null } };
}

const at = ({ file: path, line }) => (path ? `${plain(path)}:${Number(line)}` : "no place told");
const listed = (title, lines) => `### ${title}\n\n${lines.length > 0 ? `\`\`\`text\n${lines.join("\n")}\n\`\`\`` : "None."}\n\n`;

export function against(before) {
  if (!before) return "It is its first version.";
  const which = `version ${plain(before.version)}`;
  return before.lost ? `It follows ${which}, and was not compared with it: that one was withdrawn, or its code is not there any more.` : `It was compared with ${which}, at ${plain(before.commit)}.`;
}

export function summary({ before, risks, notices: { count, first } }) {
  const others = first.map((one) => `${at(one)}  ${plain(one.why)}`);
  if (count > first.length) others.push(`and ${count - first.length} more, in the artifact lint of its check`);
  const stopped = risks.moderator ? `**An automatic check stopped this version. Read its private case before approving:** ${risks.case}` : "The automatic check of its source found nothing.";
  return `${stopped}\n\n${against(before)}\n\n${listed("What does not stop it, and is good to know", others)}`;
}

function judgedBy({ tisty }) {
  const [base] = /^[0-9a-f]{40}$/.test(tisty) ? askedOnce(`compare/${tisty}...main`, ".merge_base_commit.sha", TISTY) : [];
  return base && base === tisty ? tisty : "";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { ACCOUNT: account, ID: id, MANIFEST: manifest, COMMIT: commit, REPOSITORY_ID: repositoryId, ACCOUNT_ID: accountId } = process.env;
  const pull = lastMerged({ account, id }, "main");
  const last = pull && toldOnceMerged({ id, manifest, commit, repositoryId, accountId }, pull);
  if (!last?.risks || !last.notices || last.before === undefined) throw new Error(`nothing says ${id} was read for risks before it was merged`);
  const said = summary(last);
  console.log(said);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, said);
  appendFileSync(process.env.GITHUB_OUTPUT, `judged=${judgedBy(last)}\nchange=${last.before ? "update" : "first"}\nseen=${seen(last)}\nrow=| ${WHAT} | passed: ${plain(last.risks.said)} |\n`);
}
