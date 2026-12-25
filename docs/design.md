# How it works inside

For whoever changes this repository. The code carries no comments: what is not
plain from it is here.

## The scripts

Each step of a workflow is a script, so it also runs outside of one.

| Script | What it does |
| :-- | :-- |
| `proposals.mjs` | Starts a check for each open pull request of Tisty that proposes a plugin and has no answer under today's rules |
| `proposal.mjs` | Reads what a pull request proposes, and whether it can be a version at all. Takes `ACCOUNT`, `ID` and `HEAD` |
| `result.mjs <report.json>` | Tells what a proposal came to, on the branch `results`, which `kept.mjs` writes |
| `watch.mjs <tisty>` | Starts a run for each version `main` of Tisty names that has none |
| `resolve.mjs <tisty>` | Finds where the version of a run comes from. Takes `ID`, `VERSION`, `COMMIT` and `AGAIN` |
| `same.sh <manifest.json> <sha256>` | Holds the author's manifest to the one proposed |
| `lay.sh <source> <work>` | Lays a plugin where it builds, with nothing built elsewhere |
| `build.sh <tisty> <work> <package.tar>` | Builds it in a container |
| `alike.sh <package.tar> <package.tar>` | Tells whether two builds left the same package |
| `deps.mjs` | Reads what an install brings, before and after it |
| `judge.sh <tisty> <source> <package.tar> <out> [--official]` | Holds the package to Tisty's rules, through `rules.mjs`, and packs it |
| `vulnerabilities.sh <package-lock.json>` | Has OSV-Scanner read it |
| `ran.mjs` | Asks GitHub what ran on its commit in its own repository, and how it ended. Takes `REPOSITORY`, `REPOSITORY_ID` and `COMMIT` |
| `antivirus.mjs <package.zip> [--required]` | Has VirusTotal read it. Takes `VIRUSTOTAL_KEY` |
| `alerts.mjs <folder>` | Reads what CodeQL found |
| `report.mjs <out>` | Tells what each check came to. Takes `NEEDS` |
| `held.mjs` | Tells whether its rules hold `main`. The index is signed only then |
| `approved.mjs <manifest.json> <approval.json>` | Holds a merged version to how it was merged, and leaves who approved it |
| `record.mjs write \| keep` | Writes what was signed, by which rules and by whom, and keeps it on the branch `results` |
| `target.mjs` | Tells which commit a release is made at. Takes `GITHUB_SHA` |
| `releases.mjs [--withdrawn \| --unmatched]` | The releases that are of a plugin; those withdrawn; or whether `withdrawn.json` names one never published |
| `listed.mjs <packages>` | Says whose each package is, and the day it was first signed, for the index |
| `trial.sh <tisty> <package.zip> <sha256>` | Seals a package with keys made and thrown away, and reads the index back |
| `broken.sh <tisty> <work>` | Holds that broken copies of the template are stopped, each for its own reason |

## What must stay true

### Where a version comes from

- A run only names a plugin. Its repository and commit are what `main` of Tisty
  says of it. Tisty is read through its public API, so neither repository holds a
  token of the other.
- GitHub serves, by its hash, a commit that only a fork has. So the commit has to
  be the one the repository's own `v<version>` tag names. An annotated tag is an
  object of its own, and what it names comes under `^{}`.
- GitHub never gives a number twice, and a name is free again once its owner
  leaves it. So a repository is held by its number, and its author by the one of
  the account that owns it. A repository keeps its number when it passes to
  another account, so both are asked of GitHub, and again right before signing.
- The folder of an account says nothing here of who it is: it keeps its name when
  the account changes its own. Tisty holds a new folder to that name.
- An id is of one plugin in all the folders. If two have it, neither is published,
  and a proposal for one that is in another folder of `main` is not even checked.
- What is asked of a version once it is merged is never more than what Tisty asks
  before it lets it in: one that went in and cannot be signed would be stuck. The
  rule of Tisty is `scripts/community.mjs`, and it stops at more, as when who
  proposes a plugin is not its owner.
- A plugin taken out of Tisty is still on the computers that installed it, so its
  id is not free for the next to ask.
- A file renamed in a pull request takes another plugin's away and shows only its
  new name, so a proposal may only add or change its two files.
- A tag outlives a release that was taken down, so a version is published once,
  and then only its seal may change.
- A version carries no build metadata: it names a release and its file, and a `+`
  does not survive in an address. A prerelease may hold a `-v` and an id never
  holds a dot, so at most one place splits a tag into both.

### Tisty's own plugins

- Which ids are Tisty's says Tisty, at the commit in `tisty.commit`. Both the scripts
  and the signer look, each on its own: if they did not agree, nothing is signed.
- Whose they are says `officials.json`, by a number.
- They are approved in the run that signs them. GitHub lets the job start with a yes,
  and the job then reads who gave it: an environment that lost its reviewer, or that
  GitHub made by itself, would let it start with none.
- GitHub does not say which attempt of a run an approval was for, so only the first
  one is signed.
- The run waits for days if need be. So what was merged, whose the repository is and
  the package's fingerprint are looked at after the approval and not before.
- What signs with no one waiting, the index and the plugins of others, is in another
  environment. Each secret is named after its key, as everywhere else it is kept, so
  the job asks for the officials' and takes the community's when there is none.
- They go in the index like any other, but only while the list names a key of the
  officials: the community's signs with no one waiting, so it does not vouch for them.
- A Tisty that takes its own ids out of an index would read back another than the one
  signed. So what the Tisty in `tisty.commit` does not show is left out and told, and
  goes in by itself once it does.

### Building

- Only one job runs the author's code: `build`. It has no secret, and runs it in a
  container, through `contained.sh`. Nothing it says is trusted: the next job reads
  what it left, as data.
- Installing is the only step with a network, and it runs none of the scripts it
  brings. What is installed is read before any of the author's code runs, while it is
  still what npm sent.
- npm installs from a shrinkwrap before the lockfile, and what is read is the
  lockfile, so a shrinkwrap is refused. A library inside another package comes
  under that one's hash.
- The author can write anything in a lockfile. So licenses and what production
  needs come from what was installed, finding each package as Node would.
- The build could leave a package as large as the disk, so it is cut off at 150 MB,
  well past what Tisty takes once unpacked.
- The package is taken as the build left it, links included, and whoever reads it
  refuses a link.
- A proposal is built twice: what does not come out the same cannot be built
  again once merged, nor sealed again.

### Checking

- What did not run is never told as passed. The antivirus, the checks of the
  author and the Scorecard can end well with no answer, so only what they leave counts.
- An answer from a handful of VirusTotal's engines says too little, and one engine
  that finds something is enough to stop. The free key answers four times a minute
  for every run at once.
- An `osv-scanner.toml` beside the lockfile can silence the scanner, and that
  folder is the author's. So the scanner is given an empty one of ours.
- CodeQL stops a plugin from CVSS 7, which is where it says high. In a pull request it
  would tell only of the lines it changes, so that is turned off: the trial has to see
  what a plugin would.
- The pull requests are read from the oldest, ten at most of each author, and one
  check of each author starts at a time and ten in a day. The free key of VirusTotal is
  for everyone, and so are the questions GitHub answers in an hour. The account of
  Tisty's own plugins is not held to it.
- A refusal of a proposal at its `source` may rest on something outside the pull
  request, such as a commit not pushed yet, so it is looked at again.

### The checks of the author

- They are asked of GitHub's public API. What does not answer, or is still running, is
  asked again for a quarter of an hour, and is never taken as passed.
- A run of a pull request carries the commit of its branch and tries its merge, so only
  one of a push or by hand says something of the commit.
- A workflow shows the jobs that wait for others only once they start. So its runs are
  looked at too, and not its checks alone.
- An app with nothing to say leaves a suite waiting for ever, with no check in it. So
  the suites are not looked at.
- The names of the checks are the author's words, and go to a table and to what a step
  leaves, so nothing but letters, digits and a few signs is kept of them.
- Once a proposal lacks only this, it is not checked again until they ended well.
- The trial has no repository of an author, so it asks for none, and nothing
  without them is signed.
- GitHub deletes old checks, and a version is sealed again years later. So sealing
  again asks for none: it has to be the package already published, byte by byte, and
  that is seen before it is signed.
- The trial also reads every workflow with zizmor, and stops at anything from
  medium up.

### Signing

- The signer is built before the key is in reach, and with no cache another job
  could have written.
- It takes only the package with the fingerprint that was checked, and judges it
  as an install would, on each system it names. The same files always make the
  same bytes: sorted, with no date.
- A result on the branch `results` never lets a version through. It can only stop
  one that comes out other than it was told.
- A result is of one manifest, commit, repository and account, and says all four in its
  name. Another pull request may still propose the very same, so a proposal refused at
  its `source` takes no place of one that passed by the same rules, unless that version
  was withdrawn.
- minisign asks for the password at the terminal, so it is never written anywhere.
  A key with no password closes before reading one.
- `--revoke community` and `--revoke officials` take back the key the list in force
  names, whose file may be long gone.
- With no key of the officials in the list, the one of the community seals them.
- A later day would make the key of the officials last more than its year, so it asks
  for a new one too.

### Who signed what

- GitHub deletes a run after 90 days, and with it who approved Tisty's own plugins. So
  the job that signs writes it down, and it is kept before the release is made.
- It is kept once: a file that is there already and says something else stops the job.
  No id starts with `_`, so none of its files is taken for a result.
- `withdrawn.json` is read again from `main` right before signing, since a run may have
  waited for days.

### The index

- What an entry says is read from the sealed package of its newest version, and not from
  the pull request. Its author is the name GitHub gives now to the number of the account,
  or its folder in Tisty if GitHub does not say.
- The day of a version is that of its first signature, from the record beside its release.
  Sealing it again does not make it new. A package with no record is left out.
- `abouts.json` has no signature. The signed index names its address, its size and its
  fingerprint, and both go in the same release. If it is lost, only the long texts are.
- The app refuses an index past 4 MB, and with it what is withdrawn. So before that each
  plugin keeps fewer versions.
- It is made again from what is published, so a run that is skipped or lost leaves
  nothing out of the next one.
- It names up to ten versions of each plugin, which is all Tisty reads, so that a
  Tisty too old for the newest is offered one it opens. The finished ones go
  first, as Tisty offers a trial one only where none of them opens.
- It says what Tisty understood of a manifest and not its very words: Tisty takes a
  space before a range in one and refuses a whole index for it.
- A version whose seal does not hold is left out, and never the rest: after a leak
  the index goes out before each package is sealed again.
- An earlier index signed by another key, or dated far ahead, counts for nothing:
  a leaked key may have left it.
- A package that can no longer be read, or that the app would not show, is left out
  and told, and never the rest: the withdrawals go out with that same index.
- GitHub does not let a job make a release at a commit whose workflows are not those
  of `main`, and a run may have waited while they changed. Then it is made at `main`,
  and the record of the signature says which commit signed it.
- A withdrawn release is hidden only once the index stopped naming it.
- It is read back as the app reads it before it is published.
