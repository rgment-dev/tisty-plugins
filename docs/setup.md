# Setting it up

For the owner of the repository. Follow it in order: nothing is published until
the last step.

## 1. The keys

Every key here is an SLH-DSA one of minisign, and Tisty takes no other kind. There
are three:

| Key | What it signs | Where its secret half lives | If it is lost | If it leaks |
| :-- | :-- | :-- | :-- | :-- |
| `main` | The list of keys | Your password manager, never GitHub | Sign with `spare` | A new version of Tisty with new roots |
| `spare` | The same | Another place, away from the first | Change it in the next version of Tisty | The same |
| `community` | The index and each community plugin | The `signing` environment, below | [Change it](#the-key-runs-out) | [Take it back](#a-key-that-leaked) |

Tisty's own plugins need none: each version of Tisty takes only the copies it was
built with.

You need [minisign](https://jedisct1.github.io/minisign/) 2, and Rust. On your
own computer, from a clone of this repository and in a folder outside any
repository and outside anything that syncs:

```sh
cargo run --release --locked -- new-keys <folder> main spare community
```

It asks for a password for each key, twice, and leaves two files for each:
`<name>.secret`, and `<name>.pub`, which is public.

Then, in a clone of Tisty, write the two roots and sign the first list. The day
is the last one the community's key holds, a year away at most.

```sh
cargo run --release --locked -- roots <folder> <tisty>/crates/tisty-plugin/keys
cargo run --release --locked -- list <folder> <tisty>/crates/tisty-plugin/keys --community community --until <day>
```

Merge both files in Tisty: they are public. Tisty is built with them, and this
repository reads the list from its `main`.

Keep `main.secret` and `spare.secret`, with their passwords, where the table says,
and see that you can read them back before you delete the folder.

## 2. The signing environment

*Settings › Environments › New environment*, called `signing`:

- *Required reviewers*: none. The approval is the pull request in Tisty.
- *Allow administrators to bypass configured protection rules*: off.
- *Deployment branches and tags*: *Selected branches and tags*, `main`.
- *Environment secrets*, two of them:

| Secret | What it takes |
| :-- | :-- |
| `TISTY_COMMUNITY_KEY` | The whole of `community.secret` |
| `TISTY_COMMUNITY_PASSWORD` | Its password |

They are secrets of the environment and not of the repository, so no other job
can read them.

## 3. The moderators

`moderators.json` names who may approve a plugin with a risky or critical
permission, or one that changes repository or account, by the number GitHub gives each
account. A name can change hands and a number cannot:
`gh api users/<name> --jq .id`. Nobody approves a pull request of their own, so
while there is one moderator, that person's plugins with such permissions wait
for another.

## 4. The repository

- *General › Features › Pull requests*: off. If you want to open your own,
  choose *Collaborators only* instead. A public repository can still be forked,
  and that is harmless: a fork has no secret, no environment and no release of
  this one.
- *General › Features*: Issues, Discussions, Projects and Wiki off.
- *General › Releases*: immutable releases **off**. Withdrawing a plugin turns
  its release back into a draft, which an immutable one may not allow.
- *Actions › General*: allow only actions of GitHub and
  `google/osv-scanner-action@*`, require them pinned to a full commit, set
  *Workflow permissions* to read only, and leave *Allow GitHub Actions to create
  and approve pull requests* off.
- *Rules › Rulesets*, for `main`: restrict updates, with you alone in the bypass
  list, block force pushes and deletion, and require signed commits. Some jobs can
  write releases, and this keeps them from changing the signer. The branch
  `results` stays out of it, since a job writes there. Another for tags `*`: block updates and deletion, since a tag
  is what says a version was already published.
- *Advanced Security*: private vulnerability reporting, secret scanning and push
  protection on.
- *Collaborators*: nobody.

## 5. The antivirus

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

## 6. Checking proposals

*Settings › Secrets and variables › Actions › Variables*: a repository variable
`TISTY_CHECKING` with the value `on`. From then on each pull request of Tisty
that proposes a plugin is checked, and its result goes to the branch `results`,
which the first one makes. Nothing is signed or published by it.

## 7. Rehearsing a withdrawal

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

## 8. Turning it on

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

### The key runs out

It lasts a year at most, and to go on is to change it. From 60 days before, each
run of the index warns of it. Past its day nothing is published nor installed from
the explorer; what is installed goes on.

1. `new-keys <folder> community-2028`, and with a root's file back in the folder,
   `list <folder> <keys folder> --community community-2028 --until <day>`.
2. Merge the new `list.json` in Tisty, and [hand it out](#handing-a-list-out).
3. Replace the two secrets of `signing`, and run *Index*.
4. *Seal again* each plugin, below. Until then the explorer leaves it out.

### A key that leaked

1. Turn `TISTY_PUBLISHING` off, and delete the two secrets of `signing`.
2. Put a root's file back in a folder, make a new key and sign a list that takes
   the old one back:
   `list <folder> <keys folder> --revoke community --community <new> --until <day>`.
   There `community` after `--revoke` is the key the list in force names, so its
   file is not needed. With no new key at hand, `--revoke community` alone: nobody
   signs until there is one, and what matters first is that the old one stops.
3. Merge that `list.json` in Tisty, and [hand it out](#handing-a-list-out).
4. Put the new key in `signing`, turn `TISTY_PUBLISHING` on and run *Index*. It
   goes out at once, without the plugins the old key sealed.
5. *Seal again* each plugin.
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
