# Tisty plugins

This repository builds, checks, signs and publishes the plugins that
[Tisty](https://github.com/rgdevment/Tisty) offers in its explorer.

There is no plugin code here, and no pull requests are taken. Everything a
plugin needs from a person happens somewhere else:

| To | Go to |
| :-- | :-- |
| Propose a plugin, or a new version of yours | A pull request with its manifest in [`community-plugins/`](https://github.com/rgdevment/Tisty) of Tisty |
| Start one | `templates/plugin/` of Tisty |
| Report a plugin | <rgdevment@tisty.app>, subject `[PLUGIN]` |
| Report a vulnerability in this repository | [SECURITY.md](SECURITY.md) |

## Why it is closed

What is merged here decides what gets signed, and the signature is what Tisty
trusts. So the code of others never runs in Tisty's repository, nobody outside
can propose a change to this one, and neither holds a token of the other.

## What happens to a version

1. **It is checked before it is merged.** Every ten minutes this repository reads
   the open pull requests of Tisty that propose a plugin, builds and checks each
   one as below, and tells the result in public. Tisty reads it there.
2. **It is found.** Every hour this repository reads `main` of Tisty and starts
   a run for each version that has none.
3. **It is built** from the exact commit the manifest names, in a container that
   sees only the plugin. Installing runs no scripts, and after it there is no
   network. The job holds no secret.
4. **It is checked** again, in other jobs: Tisty's own rules on structure, manifest,
   permissions, licenses and the 2 MB limit; each page opened in Chromium under
   Tisty's isolation; known vulnerabilities; static analysis of the source; and
   the engines of VirusTotal. A community plugin that no antivirus read is not
   published. The OpenSSF Scorecard of its repository informs and never stops it.
   A check that did not run is told as not run.
5. **It is approved** by a person when it asks for a risky or critical
   permission. A critical one also needs the maker's own signature, which is not
   kept here.
6. **It is signed** in a job that never runs the plugin. The signer takes only
   the package with the fingerprint that was checked and the manifest that was
   merged, and judges it once more as Tisty does when it installs one.
7. **It is published** as a release of its own, and the signed index,
   `directory.json`, is made again from all of them.

If a check fails, that version is not published. A version is published once:
any change is a new version.

The checks look for known problems and can miss others. They do not mean that
Tisty endorses a plugin: its author answers for it.

### Reading the result of a proposal

It is a file on the branch `results`, named by the plugin, the SHA-256 of its
`manifest.json` byte by byte, and the commit in its `source.json`:

```text
https://raw.githubusercontent.com/rgdevment/tisty-plugins/results/<id>/<sha256>-<commit>.json
```

| Field | What it says |
| :-- | :-- |
| `v` | 1 |
| `id`, `version`, `manifest`, `commit` | What was judged |
| `tisty` | The commit of Tisty whose rules judged it |
| `verdict` | `passed`, `failed`, or `unfinished` when a check that can stop it did not answer |
| `class` | Its riskiest permission: `minimal`, `medium`, `risky` or `critical`. `null` if the rules did not pass |
| `print`, `size` | The package's fingerprint, and its bytes as a `.zip` |
| `checks` | Each one, with its `name`, `verdict`, `said`, `what` and `url` |
| `run`, `at` | The run that told it, and when |

No file means no answer yet. Only `passed` is a pass, and it opens no door here:
once merged, the version is built and checked again. The `manifest.json` proposed
has to be, byte by byte, the one of the author's repository at that commit. One
that is `unfinished`, or that failed at its `source`, is tried again up to three
times a day, and every open proposal is judged again when this repository takes
newer rules from Tisty.

## When a plugin is withdrawn

[`withdrawn.json`](withdrawn.json) says what was withdrawn, why and when. The
index stops naming it, its release can no longer be downloaded, and the package
is kept as a record. Nothing is turned off on a computer that already has it.

```json
[
  {
    "id": "some-plugin",
    "versions": ["1.2.0"],
    "reason": "security",
    "why": "It sent the titles of tasks to a server its manifest does not name.",
    "on": "2026-12-21"
  }
]
```

`versions` takes exact versions, or `["*"]` for all of them and any to come.
`reason` is `security`, `terms`, `reports` or `author`.

## What is here

- `src/`: the signer. It packs, signs and makes the index with Tisty's own
  code, from the commit in `tisty.commit`, so the app and this repository
  cannot disagree on a format.
- `scripts/`: each step a workflow takes, so it also runs outside of one.
- `.github/workflows/`: `proposals` finds what is proposed and `proposal` checks
  one, `watch` finds what was merged, `plugin` publishes one version, `check` is
  what both are held to, `index` signs the index and withdraws, and `trial` runs
  the whole road on Tisty's template with a key that is thrown away, and on
  broken copies that must not pass.
- `docs/setup.md`: the environments, the key and the settings.

To run the trial on Linux, with Docker, Rust and Node 22, and a clone of Tisty
at the commit in `tisty.commit` where `npm ci --ignore-scripts` was run:

```sh
cargo test --locked
TISTY=<tisty> node --test "scripts/*.test.mjs"
scripts/broken.sh <tisty> "$(mktemp -d)"
```

## License

[AGPL-3.0-only](LICENSE), like Tisty. Each plugin is under the license its
manifest names.
