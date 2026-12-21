import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Opens each page of a package in Chromium, under the isolation Tisty gives it.
//   browser.mjs <tisty> <package folder> <told.json>
const [tisty, built, told] = process.argv.slice(2).map((one) => resolve(one));
const { opened } = await import(pathToFileURL(join(tisty, "templates/plugin/tisty/pages.mjs")));
const wrong = await opened(built, JSON.parse(readFileSync(told, "utf8")));
for (const one of wrong) console.error(`x  ${one}`);
if (wrong.length === 0) console.log("ok each of its pages opens, with no error, and answers");
process.exitCode = wrong.length > 0 ? 1 : 0;
