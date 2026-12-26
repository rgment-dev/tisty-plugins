# What happens to a version

All a version goes through, from its pull request in Tisty to the explorer, and how to read
what is left of it. To publish yours, follow the [README](../README.md).

1. **It is checked before it is merged.** The first version of a plugin waits for a
   moderator to put the label `plugin: run` on its pull request of Tisty. A later one
   waits for it only if it comes from another repository or account, if who proposes it
   is neither the owner nor who proposed the last one, or after a stop. Then it waits its
   turn: one is checked at a time, from 1:00 to 7:00 of Chile, first those of who had
   fewer checks that day, and then the oldest. It is built and checked as below, and the
   result is told in public. Tisty reads it there.
2. **It is found.** Every hour this repository reads `main` of Tisty and starts
   a run for each version that has none.
3. **It is built** from the exact commit the manifest names, in a container that
   sees only the plugin. Installing runs no scripts, and after it there is no
   network. The job holds no secret.
4. **It is checked** again, in other jobs: Tisty's own rules on structure, manifest,
   permissions, licenses and the 2 MB limit, with its `sdk/` as Tisty published it; the
   [checks of its own repository](#the-checks-of-its-repository); known vulnerabilities;
   its source, by static analysis and by [fixed rules](source.md); and the engines
   of VirusTotal. A community plugin that no antivirus read is not published. The OpenSSF
   Scorecard of its repository informs and never stops it. A check that did not run is
   told as not run.

   Before it is merged, and if all of that passed, DeepSeek also reads its source and
   what it says of itself, and an update beside the version before. It approves nothing.
   What it stops, a person looks at, and says no more here than that: telling the cause
   would teach how to get around it. After a stop, a new commit is checked again once a
   moderator lets it.
5. **It is held to its approval**, if it needs one. A moderator has to approve the last
   commit of the pull request that was merged when:
   - it is a first version with a risky or critical permission, or a later one with a
     critical one;
   - it asks for a permission it did not have, or reaches further with one it had;
   - it comes from another repository or another account than before;
   - who proposes it is neither the owner of its repository nor who proposed the last
     version that went in;
   - an automatic check stopped it.

   `moderators.json` names them. That pull request is the only approval there is, but
   for [Tisty's own plugins](#tistys-own-plugins). The rest goes out by itself.
6. **It is signed** in a job that never runs the plugin. The signer takes only
   the package with the fingerprint that was checked and the manifest that was
   merged, and judges it once more as Tisty does when it installs one. The seal
   is an SLH-DSA signature, and Tisty takes no other kind.
7. **It is published** as a release of its own, with the package as it was
   checked and its seal beside it, `<package>.zip.seal.json`. The signed index,
   `directory.json`, is made again from all of them, with the list of keys. Beside it
   goes `abouts.json`, with what each says of itself at length, whose fingerprint is in
   the index.

If a check fails, that version is not published. A version is published once:
any change is a new version, and only its seal is ever made again.

## Whose a plugin is

Each one is in `community-plugins/<account>/<id>/` of Tisty, and an id is of one
plugin in all the folders. `source.json` names the commit of the version and the
numbers GitHub gives its repository and the account that owns it. The commit has
to be the one of the tag `v<version>` there, and GitHub has to say both numbers
of that repository, so nobody takes a name that was left free. A plugin that
moves to another repository always waits for a moderator, and so does one whose
repository passes to another account.

## Tisty's own plugins

They have a repository each and come out here like any other: they wait for the same
label and the same turn, and are held to the same checks. What is theirs alone:

- **Who.** Their ids are those Tisty keeps for itself. One is signed only if GitHub
  says that its repository is of the account in [`officials.json`](../officials.json),
  and is refused to anyone else.
- **The approval.** Every version waits for a moderator in the run that signs it,
  whatever it asks for, since nobody approves a pull request of their own. The summary
  of that run says whether an automatic check stopped it, with a link to its private case,
  and what else is good to know. A stop holds its pull request, as any other's; the
  rest holds nothing.
- **The key.** They are sealed with the one of the officials, and never with the
  community's. With none in the list, nobody seals them.
- **Where they are.** In their release and in the index, as any other, from the Tisty
  in `tisty.commit` that shows them there. Until then the index leaves them out and
  says so. Each version of Tisty also takes in the one it names, by its SHA-256 and
  its seal.

## The checks of its repository

Every plugin has unit, integration and e2e tests that run at least 80 % of its
code, on Windows and macOS. They run in the author's own repository, by the
`check.yml` that Tisty's template brings, and never here. Of the commit in
`source.json` this repository asks GitHub that:

- it is the one of the tag `v<version>`;
- `.github/workflows/check.yml` ran on it, by a push to `main`, and ended
  well. A run of a pull request tried a merge and not that commit, so it does not count;
- no other check on it failed, was cancelled or is still running. One that was
  skipped stops nothing.

If something is missing, the version waits, and its result says what. Nothing of a
release of the author's is taken: the package is built here, from that commit.

That `check.yml` has to be the one of Tisty's template, where only the version of an
action may change. It replaces none of the checks made here.

The checks look for known problems and can miss others. They do not mean that
Tisty endorses a plugin: its author answers for it.

## Reading the result of a proposal

It is a file on the branch `results`, named by the plugin, the SHA-256 of its
`manifest.json` byte by byte, the three values of its `source.json`, and the number of
its pull request, which the first ones do not have:

```text
https://raw.githubusercontent.com/rgment-dev/tisty-plugins/results/<id>/<sha256>-<commit>-<repositoryId>-<accountId>-<proposal>.json
```

| Field | What it says |
| :-- | :-- |
| `v` | 1 |
| `id`, `version`, `manifest`, `commit`, `repositoryId`, `accountId` | What was judged |
| `proposal` | The number of its pull request in Tisty |
| `tisty` | The commit of Tisty whose rules judged it |
| `verdict` | `passed`, `failed`, or `unfinished` when a check that can stop it did not answer |
| `class` | Its riskiest permission: `minimal`, `medium`, `risky` or `critical`. `null` if the rules did not pass |
| `before` | The version it was compared with: `version`, `commit`, and `lost`, whether it could not be. `null` in a first version |
| `pull` | The SHA-256 of what its pull request said when it was read |
| `moderator` | Why a moderator has to approve it: `permission`, `new-permission`, `owner`, `proposer` or `risk`. Empty if nobody has to, and `null` if the rules did not pass |
| `risks` | Whether it was stopped, in `moderator`; `said`, in a fixed line; and `print`, `orders` and `case`, which name what is private. `null` if it was not read |
| `notices` | What the fixed rules found that stops nothing: `count`, and the `first` hundred, each with its `rule`, `file`, `line` and `why`. `null` if they did not read it |
| `print`, `size` | The package's fingerprint, and its bytes as a `.zip` |
| `checks` | Each one, with its `name`, `verdict`, `said`, `what` and `url` |
| `run`, `at` | The run that told it, and when |

No file means no answer yet. Only `passed` is a pass, and it opens no door here:
once merged, the version is built and checked again. The `manifest.json` proposed
has to be, byte by byte, the one of the author's repository at that commit. One
that is `unfinished`, or that failed at its `source`, is tried again up to three
times a day, and every open proposal is judged again when this repository takes
newer rules from Tisty.

## Reading who signed a version

Each time a version is signed, its release and the branch `results`, in
`_signed/<id>/`, get a file of their own that is never written again. It says:

- what was signed: its commit, its repository and account by their numbers, the
  package's SHA-256 and fingerprint, its riskiest permission and the key;
- by which rules: the commit of Tisty and of this repository, and each check, with the
  run of its own repository that was taken;
- by whom: the pull request, who proposed it, why it needed a moderator, if it did,
  whether an automatic check stopped it, and who approved it and where, all by the number of
  their account, and the run that signed it.

## When a plugin is withdrawn

[`withdrawn.json`](../withdrawn.json) says what was withdrawn, why and when. The
signed index says so too and stops offering it, its release can no longer be
downloaded, and the package is kept as a record.

On a computer that already has it, nothing is removed. One withdrawn for
`security` or for `terms` is paused there the next time the directory is updated,
and each person decides whether to turn it on again.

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
