# Tisty plugins

This repository builds, checks, signs and publishes the plugins that
[Tisty](https://github.com/rgment-dev/Tisty) offers in its explorer.

There is no plugin code here, and no pull requests are taken. Everything a
plugin needs from a person happens somewhere else:

| To | Go to |
| :-- | :-- |
| Propose a plugin, or a new version of yours | A pull request with its manifest in [`community-plugins/`](https://github.com/rgment-dev/Tisty) of Tisty |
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
   permissions, licenses and the 2 MB limit; the [proof of its tests](#the-proof-of-its-tests),
   which are run here too for a risky or critical permission; each page opened in
   Chromium under Tisty's isolation; known vulnerabilities; static analysis of the source; and
   the engines of VirusTotal. A community plugin that no antivirus read is not
   published. The OpenSSF Scorecard of its repository informs and never stops it.
   A check that did not run is told as not run.
5. **It is held to its approval.** One that asks for a risky or critical
   permission, or that comes from another repository or another account than
   before, is signed only if a moderator approved the last commit of the pull request that was merged.
   `moderators.json` names them. That pull request is the only approval there is,
   but for [Tisty's own plugins](#tistys-own-plugins).
6. **It is signed** in a job that never runs the plugin. The signer takes only
   the package with the fingerprint that was checked and the manifest that was
   merged, and judges it once more as Tisty does when it installs one. The seal
   is an SLH-DSA signature, and Tisty takes no other kind.
7. **It is published** as a release of its own, with the package as it was
   checked and its seal beside it, `<package>.zip.seal.json`. The signed index,
   `directory.json`, is made again from all of them, with the list of keys.

If a check fails, that version is not published. A version is published once:
any change is a new version, and only its seal is ever made again.

### Whose a plugin is

Each one is in `community-plugins/<account>/<id>/` of Tisty, and an id is of one
plugin in all the folders. `source.json` names the commit of the version and the
numbers GitHub gives its repository and the account that owns it. The commit has
to be the one of the tag `v<version>` there, and GitHub has to say both numbers
of that repository, so nobody takes a name that was left free. A plugin that
moves to another repository always waits for a moderator, and so does one whose
repository passes to another account.

### Tisty's own plugins

They have a repository each and come out here like any other, held to the same
checks. What is theirs alone:

- **Who.** Their ids are those Tisty keeps for itself. One is signed only if GitHub
  says that its repository is of the account in [`officials.json`](officials.json),
  and is refused to anyone else.
- **The approval.** Every version waits for a moderator in the run that signs it,
  whatever it asks for, since nobody approves a pull request of their own.
- **The key.** They are sealed with the one of the officials, and never with the
  community's while the list names both.
- **Where they are.** In their release and in the index, as any other, from the Tisty
  in `tisty.commit` that shows them there. Until then the index leaves them out and
  says so. Each version of Tisty also takes in the one it names, by its SHA-256 and
  its seal.

### The proof of its tests

Every plugin has unit, integration and e2e tests that run at least 80 % of its
code, on Windows and macOS. They run in the author's own repository, through a
workflow of this one, and GitHub signs that it was that workflow, on that commit
and on its own machines. A green check with no such proof does not count.

```yaml
on:
  push:
    tags: ["v*"]

permissions: {}

jobs:
  tests:
    permissions:
      actions: read
      attestations: write
      contents: read
      id-token: write
    uses: rgment-dev/tisty-plugins/.github/workflows/tests.yml@<a commit in testers.json>
```

[`testers.json`](testers.json) names the commits taken, and until which day each
one that is being replaced still is. Every job of that run has to be on a standard
machine of GitHub's. The repository has to be public, which is what a plugin needs anyway.

The author's code runs beside the check that measures it, so the proof does not
stop someone set on faking their own tests. That is why it replaces none of the
checks made here, and why the riskiest plugins are tested here again.

The checks look for known problems and can miss others. They do not mean that
Tisty endorses a plugin: its author answers for it.

### Reading the result of a proposal

It is a file on the branch `results`, named by the plugin, the SHA-256 of its
`manifest.json` byte by byte, and the three values of its `source.json`:

```text
https://raw.githubusercontent.com/rgment-dev/tisty-plugins/results/<id>/<sha256>-<commit>-<repositoryId>-<accountId>.json
```

| Field | What it says |
| :-- | :-- |
| `v` | 1 |
| `id`, `version`, `manifest`, `commit`, `repositoryId`, `accountId` | What was judged |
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

### Reading who signed a version

Each time a version is signed, its release and the branch `results`, in
`_signed/<id>/`, get a file of their own that is never written again. It says:

- what was signed: its commit, its repository and account by their numbers, the
  package's SHA-256 and fingerprint, its riskiest permission and the key;
- by which rules: the commit of Tisty and of this repository, and each check, with the
  run of its own repository that was taken;
- by whom: the pull request, who proposed it, and who approved it and where, all by the
  number of their account, and the run that signed it.

## When a plugin is withdrawn

[`withdrawn.json`](withdrawn.json) says what was withdrawn, why and when. The
signed index says so too and stops offering it, its release can no longer be
downloaded, and the package is kept as a record. Nothing is turned off on a
computer that already has it.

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
- `testers.json`: the commits of `tests` whose proof is taken.
- `officials.json`: whose account Tisty's own plugins are of, and the environment they
  are signed in.
- `.github/workflows/`: `tests` is the one a plugin's repository calls, `proposals` finds what is proposed and `proposal` checks
  one, `watch` finds what was merged, `plugin` publishes one version, `check` is
  what both are held to, `index` signs the index and withdraws, and `trial` runs
  the whole road on Tisty's template with a key that is thrown away, and on
  broken copies that must not pass.
- `docs/setup.md`: the keys, the environment and the settings.
- `docs/design.md`: what each script does, and why it is done that way.

To run the trial on Linux, with Docker, Rust, Node 22 and minisign 2, and a clone of Tisty
at the commit in `tisty.commit`:

```sh
cargo test --locked
TISTY=<tisty> node --test "scripts/*.test.mjs"
scripts/broken.sh <tisty> "$(mktemp -d)"
```

## License

[AGPL-3.0-only](LICENSE), like Tisty. Each plugin is under the license its
manifest names.
