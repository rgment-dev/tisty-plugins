import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// CVSS calls it high from here on.
const HIGH = 7;

/** What CodeQL found in one report: each alert, and whether it stops the plugin. */
export function alerts(sarif) {
  return sarif.runs.flatMap((run) => {
    const rules = new Map(
      [run.tool.driver, ...(run.tool.extensions ?? [])].flatMap((one) => one.rules ?? []).map((rule) => [rule.id, rule]),
    );
    return (run.results ?? []).map((one) => {
      const id = one.ruleId ?? one.rule?.id;
      const severity = Number(rules.get(id)?.properties?.["security-severity"] ?? 0);
      const at = one.locations?.[0]?.physicalLocation;
      return {
        stops: severity >= HIGH,
        said: `${id} (${severity || "no severity"}) at ${at?.artifactLocation?.uri}:${at?.region?.startLine}: ${one.message.text}`,
      };
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  const reports = readdirSync(folder).filter((name) => name.endsWith(".sarif"));
  if (reports.length === 0) throw new Error("CodeQL left no report");
  const found = reports.flatMap((name) => alerts(JSON.parse(readFileSync(join(folder, name), "utf8"))));
  for (const one of found) console.log(`${one.stops ? "x " : "- "} ${one.said}`);
  console.log(`${found.length} alerts, ${found.filter((one) => one.stops).length} of them high`);
  process.exitCode = found.some((one) => one.stops) ? 1 : 0;
}
