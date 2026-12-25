# What reads the source of a plugin

Two programs read a plugin as text and run nothing of it. Each leaves in
`GITHUB_OUTPUT` a `verdict`, a `said` made of our words and numbers, and `moderator`,
which is true when a person has to look before the plugin goes on. A caller has to look
at both: `risks.mjs` says `passed` with a risk, and it is `moderator` that holds it. The
verdict is written last, and a `moderator` that is missing or empty means that it did not
run.

## `code.mjs <source> <out.json> --first | --update`

Fixed rules, with no network and no secret. It needs `npm ci --ignore-scripts`.

- What stops a plugin is in `STOPS`, each with a case in `code.test.mjs`. The rest
  informs. The detail goes to `<out.json>`: rule, whether it stops, file, line and why.
- The rules are those of `eslint-plugin-sonarjs` and our own, in `syntax.mjs` for code and
  in `markup.mjs` for pages, pictures and styles. Sonar's are used only where a case proves
  that they answer with no types.
- It reads `src/`, `build.mjs` and `manifest.json`. What is in `sdk/` is held to Tisty's by
  another check.
- ESLint is given each text under a name of ours and never a folder, so it finds no
  settings of the author, and comments turn nothing off. A text it has nothing to say of
  because it did not read it counts as not read.
- `innerHTML` and `dangerouslySetInnerHTML` only inform, wherever they are named: Tisty's
  own plugins draw with them what they or Mermaid made. Turning off what makes HTML safe
  does stop.
- What is named as a password or a secret informs, since it may be a translated word, and
  stops when it looks like a real one.
- What informs is in `<out.json>` with words of its own, for whoever approves, and what is
  only of quality says `quality`.
- `import()` of an address is let through only when it leads to a library of `uses`.
- An update has to say what it changes in `CHANGELOG.md`, under a heading with its version, as
  in `## 1.2.0`. An empty section, or only headings or a comment, is not enough. Without being
  told whether it is an update, it did not run.
- A new rule is tried on Tisty's own plugins and the template before it stops anything.

## `risks.mjs <source> <answers> --orders <folder> --pull <file> --first | --before <source> | --lost`

DeepSeek reads the plugin, for a person to decide. What it is told to look for is in
`--orders`, which is private and pinned to a commit. This repository only has what sends it:
the model, its prices, the limits and how the plugin is shown. It takes `DEEPSEEK_KEY` and no
package.

- It never approves. What it finds goes to a person, and so does what cannot be sent whole.
- No answer is `unfinished`, and it did not run. What may be passing, and an answer that
  cannot be read, are asked again, three times in all.
- An answer that cannot be read is never taken as one that found nothing. If it tells of
  something, whatever it is, it goes to a person at once. If not, and no other can be read, it
  is `unfinished` and a person has to look, since what the author wrote may have caused it. The
  same goes for one that runs out of time every time. All that it said is kept in `<answers>`.
- When an answer ends before its list, what the model thought is what it said. Beside a list
  it does not count, since it thinks of what it then rules out, nor when DeepSeek went down.
- What it prints and gives to the next step is public, so it has only the verdict, whether a
  person has to look and a fixed phrase, the same whatever the cause.
- The cause, the tokens and the cost are only in `<answers>`, which is private: it is no
  artifact and goes to no public branch. `<print>.json` is the answer, and
  `<print>.failed.json` says why there was none and is never taken as one.
- What the author wrote is sent as data, each line behind its number.
- `--before` is the source of the last version published here. `--lost` says that there was one
  and that it is not compared, and goes to a person. `--pull` is a file with the text of the
  pull request, empty when it has none.
- Without its orders, whole, without `--pull` or without being told which version came before,
  it did not run.
- The answer is used again, so the same code has the same one once merged. The print is of all
  that is shown, of the model, its limits and its orders. `risks.mjs --print <source>`, with the
  same options, says it.
