import { asked } from "./wanted.mjs";

const WORKFLOWS = ".github/workflows/";
const MOST_TOLD = 300;

const { GITHUB_SHA: sha } = process.env;
const since = asked(`compare/${sha}...main`, ".files[] | .filename, (.previous_filename // empty)");
const same = since.length < MOST_TOLD && !since.some((path) => path.startsWith(WORKFLOWS));
console.log(same ? sha : "main");
