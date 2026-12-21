# Setting it up

For the owner of the repository. Follow it in order: nothing is published until
the last step.

## 1. The approval environment

*Settings › Environments › New environment*, called `approval`:

- *Required reviewers*: you. Leave *Prevent self-review* off, or you could not
  approve a run you started.
- *Allow administrators to bypass configured protection rules*: off.
- *Deployment branches and tags*: *Selected branches and tags*, `main`.
- No secrets.

A run with a risky or critical permission waits here. Its summary lists each
permission with its reason and what each check came to. After 30 days with no
answer it fails by itself.

## 2. The signing environment

Another one, called `signing`:

- *Required reviewers*: none. Every version and every index is signed here.
- *Allow administrators to bypass configured protection rules*: off.
- *Deployment branches and tags*: *Selected branches and tags*, `main`.

## 3. The key

On your own computer, with Rust installed, from a clone of this repository.
Choose a folder outside any repository and outside anything that syncs:

```sh
cargo run --release --locked -- new-key <folder>
```

It prints the **root**, which is public, and leaves three files:

| File | What it is | Where it goes |
| :-- | :-- | :-- |
| `root.seed` | The root's secret. It vouches for signing keys | Your password manager. Never GitHub |
| `TISTY_DIRECTORY_KEY.txt` | The signing key, secret | In `signing`, *Add environment secret*, `TISTY_DIRECTORY_KEY` |
| `TISTY_DIRECTORY_CERTIFICATE.txt` | The root's word for that key, public | In `signing`, *Add environment variable*, `TISTY_DIRECTORY_CERTIFICATE` |

Delete the three files once each is in its place. The key is a secret of the
environment and not of the repository, so no other job can read it.

The root goes into Tisty, as `TISTY_DIRECTORY_ROOT` when a release is compiled.
Without it the explorer reads nothing.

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
- *Rules › Rulesets*, for `main`: block force pushes and deletion, and require
  signed commits. Another for tags `*`: block updates and deletion, since a tag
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
gh release create rehearsal README.md --repo rgdevment/tisty-plugins --latest=false --notes rehearsal
gh release edit rehearsal --repo rgdevment/tisty-plugins --draft
curl -sIL https://github.com/rgdevment/tisty-plugins/releases/download/rehearsal/README.md | grep HTTP
```

The last line has to end in 404. If it does not, do not go on: a withdrawn
package could still be downloaded. Delete the draft when you are done.

## 8. Turning it on

*Settings › Secrets and variables › Actions › Variables*: a repository variable
`TISTY_PUBLISHING` with the value `on`. Any other value stops the watch, the
signing, the publishing and the index, so it is the switch to pull if the key or
this repository looks wrong. **It stops withdrawals too:** if what is wrong is a
plugin, leave it on, withdraw the plugin, and wait for the index to run.

Then *Actions › Index › Run workflow*. It leaves a release with an empty,
signed `directory.json`. To see that it holds under your root:

```sh
gh release download --repo rgdevment/tisty-plugins --pattern directory.json
cargo run --release --locked -- open directory.json . --root <root>
```

## Later

- **Withdraw a plugin:** add it to `withdrawn.json` on `main`, and take its
  manifest out of Tisty. The index runs by itself, and ends in red if it was
  asked to withdraw something that was never published.
- **Change the signing key:** put `root.seed` back in a folder, run `new-key`
  there, replace the secret and the variable, and run the index, which is signed
  again with the new key. The root stays, so Tisty needs no change. If the old
  key **leaked**, that is not enough: a Tisty already installed goes on trusting
  it until a new version of Tisty takes it back, and from then on each package it
  sealed is refused too, so each plugin needs a new version here first.
- **Take newer rules from Tisty:** put the commit in `tisty.commit` and in both
  lines of `Cargo.toml`, run `cargo update -p tisty-plugin -p tisty-share-proto`,
  and let the trial pass.
- **If plugins stop coming:** GitHub turns a scheduled workflow off after 60 days
  with no activity in a public repository. *Actions › Watch Tisty › Enable*,
  and the same for *Watch proposals* and *Index*.
