# How it works inside

For whoever changes this repository. The code carries no comments: what is not
plain from it is here.

## The scripts

Each step of a workflow is a script, so it also runs outside of one.

| Script | What it does |
| :-- | :-- |
| `proposals.mjs` | Starts the check of the next open pull request of Tisty that proposes a plugin and has no answer under today's rules. Takes `PULL`, to check one now |
| `proposal.mjs` | Reads what a pull request proposes, and whether it can be a version at all. Takes `ACCOUNT`, `ID` and `HEAD` |
| `before.mjs` | Finds the version an update is compared with, and whether its code is still there. Takes `ID` and `VERSION` |
| `pull.mjs <out>` | Leaves in a file what the pull request says of itself. Takes `PULL` and `HEAD` |
| `result.mjs <report.json>` | Tells what a proposal came to, on the branch `results`, which `kept.mjs` writes |
| `watch.mjs <tisty>` | Starts a run for each version `main` of Tisty names that has none |
| `moderator.mjs` | Says why a moderator has to approve a version |
| `resolve.mjs <tisty>` | Finds where the version of a run comes from. Takes `ID`, `VERSION`, `COMMIT` and `AGAIN` |
| `same.sh <manifest.json> <sha256>` | Holds the author's manifest to the one proposed |
| `lay.sh <source> <work>` | Lays a plugin where it builds, with nothing built elsewhere |
| `build.sh <tisty> <work> <package.tar>` | Builds it in a container |
| `alike.sh <package.tar> <package.tar>` | Tells whether two builds left the same package |
| `sdk.mjs` | Holds the author's `sdk/`, `check.yml` and `check` script to the ones Tisty published |
| `deps.mjs` | Reads what an install brings, before and after it |
| `judge.sh <tisty> <source> <package.tar> <out> [--official]` | Holds the package to Tisty's rules, through `rules.mjs`, and packs it |
| `open.sh <tisty> <package.zip>` | Opens each page of the package in a container with no network, through `open.mjs` |
| `vulnerabilities.sh <package-lock.json>` | Has OSV-Scanner read it |
| `ran.mjs` | Asks GitHub what ran on its commit in its own repository, and how it ended. Takes `REPOSITORY`, `REPOSITORY_ID` and `COMMIT` |
| `code.mjs`, `risks.mjs` | Read its source, by fixed rules and with DeepSeek. [source.md](source.md) says how |
| `answers.mjs` | Shows who has to approve a version whether it was stopped, and where its private case is |
| `cases.mjs answered \| waiting \| reviewed` | Keeps in the private repository what was answered, the case of what was stopped, and what the weekly review found |
| `stops.mjs` | Keeps on `results` which plugin is stopped, of which account, at which commit and since when |
| `antivirus.mjs <package.zip> [--required]` | Has VirusTotal read it. Takes `VIRUSTOTAL_KEY` |
| `review.mjs fetch \| read <folder>` | Brings what the index offers today, and has each version read again |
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
  environment. Each secret is named after its key, as everywhere else it is kept.
- They go in the index like any other, but only while the list names a key of the
  officials: the community's signs with no one waiting, so it does not vouch for them.
- A Tisty that takes its own ids out of an index would read back another than the one
  signed. So what the Tisty in `tisty.commit` does not show is left out and told, and
  goes in by itself once it does.

### Building

- Two jobs run the author's code: `build` and `opens`. Neither has a secret, and each
  runs it in a container, through `contained.sh`. Nothing they say is trusted: the next
  job reads what `build` left, as data, and `opens` leaves nothing.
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

### Opening

- Building and reading a plugin never ran its pages, so one that fails on opening went in.
  Its author's `npm run check` opens them, but in their own repository.
- What is opened is the package that was judged, the very one that is signed, with the
  simulator of the pinned Tisty and never the author's `sdk/`.
- A page stops it if it does not load, does not answer, writes an error, leaves, or calls
  what its `manifest.json` does not ask for. The simulator of Tisty tells the last only
  through its calls, so `open.mjs` drives it itself, as `pages.mjs` of Tisty does: change
  them together. A plugin with no page has nothing to open, and passes saying so.
- A call whose name is put together while it runs passes the rules, which read names.
  Opening catches it only if the page makes it on its own, or for a command.
- The pages run in the sandbox of a browser, and the verdict is the exit code of its
  container, read outside of it. So a page cannot pass itself by what it says. A flaw of
  the browser would reach the container, where Chromium runs with no sandbox of its own:
  the container has no network, no secret and nothing another job reads.
- What a page writes reaches the log, where a runner takes orders from lines that start
  with `::`. So outside the container every line is indented and stripped of them.
- `open.image` holds the browser, and has to be of the version of `playwright-core` in
  `package.json`.
- It is run again when a version is sealed, with the Tisty pinned then. A simulator that
  grows stricter could stop one that was merged: see it before moving `tisty.commit`.

### What is published

- What is known changes after a version is published, so each week every version the
  signed index offers is read again by the antivirus, and its lockfile, at the commit its
  record names, by OSV-Scanner.
- It withdraws nothing and has no token that writes here: it fails, and the owner decides.
  What could not be read fails too, and is never told as read. Only with no index
  published, or an empty one, there is nothing to say.
- What a public run says is public, so it fails with the same words whatever it was, and
  names no plugin. The plugin, the version and the cause go to the private repository,
  which opens an issue for each version, and one for all that could not be read.
- It is told once: another week that finds the same writes nothing. The number of engines
  that ran is no news, and what was not read this time stands as it was told.
- The lockfiles go first, since they take seconds and the antivirus takes minutes. One
  that stops answering is not asked again that week, or waiting for it would take the
  time of the rest.
- The newest version of each plugin goes before any older one, so what does not fit is old.
- One key of VirusTotal serves this and the proposals, so it reads one version after
  another, and on a day and hour the queue of proposals does not run. Past four hours and
  a half, what is left is told as not read.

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
- One proposal is checked at a time, and each author has ten checks in a day. The free
  key of VirusTotal is for everyone, and so are the questions GitHub answers in an hour.
  GitHub's `concurrency` keeps one waiting and drops the rest, so the queue is the list
  of pull requests: each round starts the next one only if none is running.
- Of each author the ten oldest pull requests are read. The account of Tisty's own
  plugins is not held to that, since most of what it has open there is no plugin.
- A label counts by who put it, and GitHub says it by the number of the account. It lets
  a check start and approves nothing, so who proposes may put it if they are a moderator.
- It counts while the pull request proposes the same id, from the same repository and
  account, as when it was put. Tisty writes that in a comment of the pull request at that
  moment, and only one of the account of GitHub Actions, by its number, counts. The words
  are those of `scripts/community.mjs` of Tisty: change them in both.
- The author's `sdk/` is held to the one of the pinned Tisty, or to the one Tisty tagged
  with the version it says it is, so a new one does not stop who has yet to bring it. Once
  merged, the one of the Tisty that judged it counts too, or a version could be stuck. A
  hidden file there is refused, since the list of Tisty's own check passes over them.
- npm installs from the address in a lockfile, whatever version is written beside it, and
  OSV-Scanner believes the version. So the name and version of each package installed are
  held to those the lockfile says.
- A refusal of a proposal at its `source` may rest on something outside the pull
  request, such as a commit not pushed yet, so it is looked at again.

### The risks in the source

- What it looks for, what it answers and why it stops a version are private, in
  `tisty-plugins-review`, or an author could try against the same review until it passed.
  Here `orders.commit` says which orders it reads. They are taken out of `main`, since git
  tells in the log the title of a commit it checks out by its hash.
- What a job of a public repository prints, leaves for the next or uploads is public. So
  the job that asks also delivers the answer, and only a fixed phrase leaves it. It runs
  nothing of the author's.
- A deploy key that writes also reads, and there is none that only writes. So there are
  two, and the step that asks is given neither.
- The answer and its case go in one commit, so neither is kept without the other. If they
  can't be delivered, the job fails and the version was not read. Why it did not answer is
  delivered too, though the job fails then.
- A version whose answers could not be read waits for a moderator, as a stopped one does,
  and the queue does not try it again on its own. It does when nothing answered. It waits
  only once its case was delivered, or nobody would know of it.
- How long that job took is public, and may tell how much was asked.
- Once a plugin is stopped, each commit waits for the label again, in any pull request.
  The label and its comment have to be of that very commit and later than the stop. A reading that finds
  nothing does not end it: that commit goes on, and the next one waits too. It ends when
  `main` of Tisty has another version of that plugin than when it was stopped.
- A stop is of an account. It is the owner of the repository when who proposed it answers
  for the plugin, as its owner or as who proposed the last version, and then it holds what
  anyone proposes from there. Otherwise it is who proposed it, and holds nobody else.
- Tisty reads the same file and holds to the same. The rule is `stopOf` here and
  `stopOver` in `scripts/community.mjs` of Tisty: change them in both.
- An update from another repository or account than the one in Tisty waits for the label
  too, and so does one proposed by who is neither the owner nor who proposed the last one:
  anyone can propose one, and each check costs money and a turn.
- An update is read next to the last version published here that was not withdrawn: what
  a withdrawn one already had would not come out as a change. With none lower, it is the
  highest: an id that comes back with a lower number is not new.
- Its code is the one its signature names, in the record on the branch `results`, and its
  repository is found by its number. If either is not there any more, or every version was
  withdrawn, it says `lost`, and a moderator looks. Anything else that fails stops the
  run, so it never passes for new.
- Only the proposal decides what a version is compared with. Once merged it takes the
  same, or an old one could not be sealed again after a newer one came out. While it is
  open, another version published or withdrawn has it read again.
- The text of the pull request is anyone's, so it goes in a file and never through an
  output or a variable. It is read once, or two readings could tell two texts. Editing it
  later has nothing read again: what is published comes from the commit, and each reading
  costs money. Its hash is in the result and in the record.
- It is asked last, and only of what passed the rest, since each answer costs money.
- A risk ends as `passed`, since a person decides. So what is left has to say whether a
  moderator is needed: with no word of it, or none found and no answer to show for it, it
  counts as not run.
- It is asked of a proposal and not again once merged: another answer then would stop a
  version that a moderator already saw. The one kept is of the same commit.
- What the fixed rules find and does not stop a plugin is told in public.
- The signer compares what the result says with what the run showed, so a yes is for what
  was read.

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
- Why a moderator has to approve is told in the result, for Tisty to ask for it, and
  worked out again before signing from what was merged. Whether a permission is new is
  decided as `Grant::covers` of Tisty does when it updates one.
- Who proposed the last version is who opened its pull request, and not the author of its
  commit, which GitHub takes from an address anyone can write.
- An update that asks for the risky permissions it already had is sealed as listed and
  not as reviewed, since nobody looked at it. A critical one is never sealed like that.
- A result on the branch `results` never lets a version through: everything it tells is
  looked at again, and it can only stop one that comes out otherwise. The risks are the
  exception, since they are not asked twice.
- A result is of one manifest, commit, repository, account and pull request, and says all
  five in its name. What is read of a proposal takes in what its pull request says, so it
  tells nothing of another with the same two files, and each has its own tries.
- One refused at its `source` takes no place of one of the same pull request that passed
  by the same rules, unless that version was withdrawn.
- One that passed stands once its version is in `main` of Tisty: a reading that ends later
  would leave merged what cannot be signed.
- The first results have no number of a pull request in their name. They are read only of
  what was merged already, or those versions could not be sealed again.
- An approval of a version that was stopped counts only if it is later than its result,
  here and in Tisty.
- minisign asks for the password at the terminal, so it is never written anywhere.
  A key with no password closes before reading one.
- `--revoke community` and `--revoke officials` take back the key the list in force
  names, whose file may be long gone.
- Which key seals an id says Tisty, in `Keys::for_id`, and neither answers for the other.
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
