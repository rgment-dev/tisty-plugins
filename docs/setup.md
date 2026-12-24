# Setting it up

For the owner of the repository. Follow it in order: nothing is published until
the last step, and each step rests on the ones before it.

## 1. The repository

First of all, because whoever changes `main` changes what gets signed, and some
jobs here hold a token that can write. A plugin is not signed while `main` is not
held.

1. *Settings › Rules › Rulesets › New branch ruleset*, for `main`, *Active*:
   - *Restrict updates*, *Restrict deletions* and *Block force pushes*. The signer
     looks for these three and stops without them.
   - *Require signed commits*.
   - *Bypass list*: *Repository admin*, which is you alone, as *Exempt*: the rules are
     not run for you, so you can merge.
2. *New tag ruleset*, for `*`, with the same *Bypass list*: *Restrict updates*,
   *Restrict deletions* and *Block force pushes*, since a tag is what says a version
   was already published.
3. Another branch ruleset, for `results`, with no *Bypass list*: *Restrict deletions* and
   *Block force pushes*. The jobs write there, and what they wrote says who approved and
   signed each version.
4. See that the first one holds. It has to name `update`, `deletion` and
   `non_fast_forward`:

   ```sh
   gh api repos/rgment-dev/tisty-plugins/rules/branches/main --jq '.[].type'
   ```

5. *Settings › Actions › General*: allow only actions of GitHub, require them pinned to
   a full commit, set *Workflow permissions* to read only, and leave *Allow GitHub
   Actions to create and approve pull requests* off.
6. *Settings › General*:
   - *Pull requests*: *Collaborators only*, since the code comes in by them. A
     public repository can still be forked, and that is harmless: a fork has no
     secret, no environment and no release of this one.
     Only squash merging, so that each one is a single commit of `main`.
   - *Issues*, *Discussions*, *Projects* and *Wiki* off.
   - *Releases*: immutable releases **off**. Withdrawing a plugin turns its release
     back into a draft, which an immutable one may not allow.
7. *Settings › Advanced Security*: private vulnerability reporting, secret scanning
   and push protection on.
8. *Settings › Collaborators*: nobody.

## 2. The environments

*Settings › Environments › New environment*, two of them. Make both before any key:
GitHub makes one with no protection for a job that names one that is not there.

| | `signing` | `community` |
| :-- | :-- | :-- |
| What signs in it | Tisty's own plugins | The index and the plugins of others |
| *Required reviewers* | You | None: it goes out by itself |
| *Prevent self-review* | Off, or you could not approve what you publish | |
| *Allow administrators to bypass configured protection rules* | Off | Off |
| *Deployment branches and tags* | *Selected branches and tags*, `main` | The same |

A job reaches the secrets of the one environment it names, so what runs in
`community` never sees what is in `signing`.

To see that `signing` holds, this has to say `false`, and your number after it:

```sh
gh api repos/rgment-dev/tisty-plugins/environments/signing --jq '.can_admins_bypass, .protection_rules[].reviewers[]?.reviewer.id'
```

## 3. The keys

Every key here is an SLH-DSA one of minisign, and Tisty takes no other kind:

| Key | What it signs | Where its secret half lives | If it is lost | If it leaks |
| :-- | :-- | :-- | :-- | :-- |
| `main` | The list of keys | Your password manager, never GitHub | Sign with `spare` | A new version of Tisty with new roots |
| `spare` | The same | The same, as items of its own | Change it in the next version of Tisty | The same |
| `community` | The index and each community plugin | The `community` environment | [Change it](#the-keys-run-out) | [Take it back](#a-key-that-leaked) |
| `officials` | Tisty's own plugins | The `signing` environment | The same | The same |

**You choose whether there is an `officials`.** With one, a stolen `community` seals
no plugin of Tisty's own. Without it, leave its name out of the commands below and
`community` seals them too. Which one it is, the list of keys says and no code does,
so you can [add it later](#a-key-for-the-officials-later).

You need [minisign](https://jedisct1.github.io/minisign/) 2, and Rust. On your
own computer, from a clone of this repository and in a folder outside any
repository and outside anything that syncs:

```sh
cargo run --release --locked -- new-keys <folder> main spare community officials
```

It asks for a password for each key, twice, and leaves two files for each:
`<name>.secret`, and `<name>.pub`, which is public. Use only plain letters, digits and
signs in the passwords: an accented one can reach GitHub as another.

Then, in a clone of Tisty, write the two roots and sign the first list. The day
is the last one the keys hold, a year away at most.

```sh
cargo run --release --locked -- roots <folder> <tisty>/crates/tisty-plugin/keys
cargo run --release --locked -- list <folder> <tisty>/crates/tisty-plugin/keys --community community --officials officials --until <day>
```

Merge both files in Tisty: they are public. Tisty is built with them, and this
repository reads the list from its `main`.

## 4. The secrets

*Settings › Environments*, and in each one *Environment secrets*, never in the secrets
of the repository, where any job could read them:

| Environment | Secret | What it holds |
| :-- | :-- | :-- |
| `community` | `COMMUNITY_PQ_SIGNING_KEY` | The whole of `community.secret` |
| | `COMMUNITY_PQ_SIGNING_PASSWORD` | Its password |
| `signing` | `OFFICIALS_PQ_SIGNING_KEY` | The whole of `officials.secret` |
| | `OFFICIALS_PQ_SIGNING_PASSWORD` | Its password |

With no `officials`, put the two of `community` in `signing` as well, under the same
names they have there.

In the password manager each key has the name it has here, an item for each value, and
its public half beside it, which is the second line of its `.pub`:

| File | Secret half | Password | Public half |
| :-- | :-- | :-- | :-- |
| `main` | `PLUGINS_ROOT_PQ_SIGNING_KEY` | `PLUGINS_ROOT_PQ_SIGNING_PASSWORD` | `PLUGINS_ROOT_PQ_KEY` |
| `spare` | `PLUGINS_ROOT_PQ_SIGNING_KEY_SPARE` | `PLUGINS_ROOT_PQ_SIGNING_PASSWORD_SPARE` | `PLUGINS_ROOT_PQ_KEY_SPARE` |
| `community` | `COMMUNITY_PQ_SIGNING_KEY` | `COMMUNITY_PQ_SIGNING_PASSWORD` | `COMMUNITY_PQ_KEY` |
| `officials` | `OFFICIALS_PQ_SIGNING_KEY` | `OFFICIALS_PQ_SIGNING_PASSWORD` | `OFFICIALS_PQ_KEY` |

The two of the root never go to GitHub. See that you can read each one back, both
lines of a secret half included, before you delete the folder.

## 5. Who approves

`moderators.json` names who may approve a plugin with a risky or critical
permission, or one that changes repository or account, by the number GitHub gives
each account. A name can change hands and a number cannot:
`gh api users/<name> --jq .id`. Nobody approves a pull request of their own, so
while there is one moderator, a community plugin of that person with such
permissions waits for another.

**Tisty's own plugins are approved when they are signed.** Those are the ones whose
id Tisty keeps for itself, from a repository of the account in `officials.json`. Each
version waits in *Actions* for a *Review deployments › signing › Approve* by one of
`moderators.json`, whatever it asks for. Before you approve, see in the summary of
that run which version it is and what it asks for. Every other check is the same as
for anyone, and if someone else proposed it, a moderator approves the pull request too.

If a run fails after your approval, start *Publish a plugin* again instead of running
its jobs again: only the first attempt of a run is signed.

## 6. The antivirus

A community plugin is not published until an antivirus reads it.

1. Register in [VirusTotal Community](https://www.virustotal.com/gui/join-us).
   It is free, and one account is all it allows.
2. Copy the key from [your API key](https://www.virustotal.com/gui/my-apikey).
3. *Settings › Secrets and variables › Actions › Secrets*: a repository secret
   called `VIRUSTOTAL_KEY`.

It is a secret of the repository because two workflows use it. Only the job that
sends the finished package reads it, and that job runs nothing of the plugin's.

- **What it takes:** 4 requests a minute and 500 a day. A check spends some 10.
- **What it asks:** its public key must not be used in a commercial product or
  service. If Tisty ever charges for plugins, this needs a paid one.
- **What it shares:** each package sent stays with VirusTotal and those who work
  with it. They are packages that are to be public.
- **If it is down** for half an hour, a proposal is tried again by itself. A
  version already merged is not: run *Publish a plugin* again for it.
- **If one engine is wrong** about a plugin, it is stopped all the same. Ask that
  engine to correct it, and run *Check a proposal* or *Publish a plugin* again.

**Socket** is not used yet and is told as not run. Its free account at
[socket.dev](https://socket.dev) has one API token, which is enough, and there is
nothing to do with it until a check here uses it.

## 7. The tests plugins bring

Nothing is published until `testers.json` names a commit of `tests.yml`: follow
[The first time](#the-tests-plugins-call), below.

## 8. Checking proposals

*Settings › Secrets and variables › Actions › Variables*: a repository variable
`TISTY_CHECKING` with the value `on`. From then on each pull request of Tisty
that proposes a plugin is checked, and its result goes to the branch `results`,
which the first one makes. Nothing is signed or published by it.

## 9. Rehearsing a withdrawal

Withdrawing rests on GitHub turning a published release back into a draft and no
longer serving its files. Its documentation does not say so in full, so see it
once, before anything real depends on it:

```sh
gh release create rehearsal README.md --repo rgment-dev/tisty-plugins --latest=false --notes rehearsal
gh release edit rehearsal --repo rgment-dev/tisty-plugins --draft
curl -sIL https://github.com/rgment-dev/tisty-plugins/releases/download/rehearsal/README.md | grep HTTP
```

The last line has to end in 404. If it does not, do not go on: a withdrawn
package could still be downloaded. Delete the draft when you are done.

## 10. Turning it on

First, `testers.json` has to name the commit of `main` that last changed `tests.yml`,
once it is merged, since with none no plugin is published:

```sh
gh api 'repos/rgment-dev/tisty-plugins/commits?sha=main&path=.github/workflows/tests.yml&per_page=1' --jq '.[0].sha'
```

It goes in as `[{ "commit": "<those 40 characters>" }]`, and *The first time* in
[the tests plugins call](#the-tests-plugins-call) says how to see that it holds.

Then, in *Settings › Secrets and variables › Actions › Variables*, a repository variable
`TISTY_PUBLISHING` with the value `on`. Any other value stops the watch, the
signing, the publishing and the index, so it is the switch to pull if the key or
this repository looks wrong. **It stops withdrawals too:** if what is wrong is a
plugin, leave it on, withdraw the plugin, and wait for the index to run.

Then *Actions › Index › Run workflow*. It leaves a release with an empty,
signed `directory.json`. To see that it holds as Tisty would:

```sh
gh release download --repo rgment-dev/tisty-plugins --pattern directory.json
cargo run --release --locked -- open directory.json . --keys <tisty>/crates/tisty-plugin/keys
```

## Later

- **Withdraw a plugin:** add it to `withdrawn.json` on `main`, and take its
  manifest out of Tisty. The index runs by itself, and ends in red if it was
  asked to withdraw something that was never published.
- **Move one of Tisty's own plugins to another account:** put its number in
  `officials.json` and in `.github/workflows/tests.yml`.
- **Take newer rules from Tisty:** put the commit in `tisty.commit`, in
  `Cargo.toml` and in `.github/workflows/tests.yml`, run
  `cargo update -p tisty-plugin`, and let the trial pass. Then
  [take the new tests](#the-tests-plugins-call).
- **If plugins stop coming:** GitHub turns a scheduled workflow off after 60 days
  with no activity in a public repository. *Actions › Watch Tisty › Enable*,
  and the same for *Watch proposals* and *Index*.

### The tests plugins call

A plugin's repository calls `tests.yml` pinned to a commit of this one, and only
the commits in `testers.json` are taken. With none, no plugin is published.

1. Merge the change of `tests.yml` in `main`, and take that commit's 40 characters.
2. Add it to `testers.json`, and give the one before a last day, some months away.
   A proof signed up to that day goes on being taken:

   ```json
   [
     { "commit": "<the new one>" },
     { "commit": "<the one before>", "until": "2027-06-30" }
   ]
   ```

3. Put the new commit in the template of Tisty, for the next author to start from.

To stop taking one at once, take its line out. A version already published stays,
and is not sealed again until its author runs the new tests on that commit.

**The first time**, before `TISTY_PUBLISHING` is on, call it from a public
repository of your own. Register there a runner of your own with the label
`windows-latest`, and see that a run that lands on it proves nothing. Take it out,
run it again, and see that this ends well:

```sh
REPOSITORY=<owner>/<name> REPOSITORY_ID=<its number> COMMIT=<the commit> node scripts/tested.mjs
```

### The keys run out

They last a year at most, and to go on is to change them. From 60 days before, each
run of the index warns of it. Past its day nothing is published nor installed from
the explorer; what is installed goes on.

1. `new-keys <folder> community-2028`, and with a root's file back in the folder,
   `list <folder> <keys folder> --community community-2028 --until <day>`. If the
   list names a key of the officials, make and name a new one too, with
   `--officials officials-2028`.
2. Merge the new `list.json` in Tisty, and [hand it out](#handing-a-list-out).
3. Replace the two secrets of `community`, and those of `signing`, and run *Index*.
4. *Seal again* each plugin, below. Until then the explorer leaves it out, and no
   build of Tisty takes in one of its own.

### A key for the officials, later

From the moment a list names one, no seal `community` left over a plugin of Tisty's
own holds any more. So do all of it, with no build of Tisty in between:

1. `new-keys <folder> officials`, and with a root's file back in the folder,
   `list <folder> <keys folder> --officials officials`.
2. Merge that `list.json` in Tisty, and put the new key and its password in `signing`,
   as `OFFICIALS_PQ_SIGNING_KEY` and `OFFICIALS_PQ_SIGNING_PASSWORD`. Take the two of
   `community` out of it.
3. *Seal again* each of Tisty's own plugins, below, and approve each one.

### A key that leaked

1. Turn `TISTY_PUBLISHING` off, and delete the two secrets of its environment, or
   of both if the same key was in both.
2. Put a root's file back in a folder, make a new key and sign a list that takes
   the old one back:
   `list <folder> <keys folder> --revoke community --community <new> --until <day>`.
   There `community` after `--revoke` is the key the list in force names, so its
   file is not needed. For the key of the officials it is `--revoke officials
   --officials <new>`, with `--community` and `--until` left out. The key that did
   not leak stays as long as `<day>` is no later than before. With no new key at
   hand, `--revoke community` alone: nobody signs until there is one, and what
   matters first is that the old one stops.
3. Merge that `list.json` in Tisty, and [hand it out](#handing-a-list-out).
4. Put the new key in its environment, turn `TISTY_PUBLISHING` on and run *Index*. It
   goes out at once, without the plugins the old key sealed.
5. *Seal again* each plugin that key sealed.
6. Look at the releases and at `results` for anything you do not recognise.

### Handing a list out

A new list reaches a Tisty already installed in one of three ways:

- **With its daily look for a new version**, once a version of Tisty built with
  that list is out, or its *Plugin keys* workflow is run. It asks nothing more of
  the network.
- **With the index**, when the person refreshes the explorer. Opening the explorer,
  or a plugin, shows what was kept and asks for nothing.
- **With its next version**, which is built with it.

A copy from the Microsoft Store looks for its version in the Store, so the first
way reaches it only when the Store's catalog does not answer. If that person never
refreshes the explorer nor updates, what is left is the day the key runs out.

### Seal again

*Actions › Publish a plugin › Run workflow*, with the `id`, `version` and
`commit` that `main` of Tisty names, and *Seal again* ticked. It builds and checks
that version once more from its source, holds it to the package already
published, byte for byte, and replaces only the seal beside it. So it never takes
the word of the key that leaked. Older versions are not sealed again: whoever has
one is offered the newest.
