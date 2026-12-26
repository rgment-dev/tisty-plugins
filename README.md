# Tisty plugins

This repository builds, checks, signs and publishes the plugins that
[Tisty](https://github.com/rgment-dev/Tisty) offers in its explorer. A plugin is
never proposed here: its code stays in a repository of yours, and you propose it
in Tisty's.

> **It is not open yet.** No plugin is taken nor published, and the Tisty you can
> download today does not install them. You can already make yours and check it, with
> the first two steps below.

## Publish your plugin

You need [Node](https://nodejs.org) 22.18 or later, Git, a GitHub account and
[its command](https://cli.github.com), `gh`.

### 1. Make it

Start from Tisty's template, a small plugin that works:

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/rgment-dev/Tisty template
git -C template sparse-checkout set npm/create-plugin/template
cp -R template/npm/create-plugin/template my-plugin
cd my-plugin
git init -b main
npm install
npm run check
```

`npm run check` builds it and says what is missing. Run it again after each change.
[The guide](https://github.com/rgment-dev/Tisty/blob/main/npm/create-plugin/template/sdk/README.md)
says what a plugin can add and how to make this one yours.

### 2. Put it on GitHub

Write the address of your repository in `repository`, in `manifest.json`, and commit
everything. Then:

```sh
gh repo create my-plugin --public --source . --push
```

The template brings a workflow, *Check*, that tests the plugin on Windows and macOS.
See in *Actions* that it ends well. Your tests run only there, never here.

### 3. Prepare the version

1. Write the version in `manifest.json` and in `package.json`: the same in both. Here,
   `1.1.0`.
2. Say in `CHANGELOG.md` what it brings, for whoever uses it. From the second version on
   this is required, and it has to tell each new permission, each new site it talks to
   and all that it does in another way:

   ```md
   ## 1.1.0

   - Shows the tasks of the week, and no longer only those of today.
   - Asks for `network.fetch`, to read the weather from api.example.com.
   ```

3. Commit both to `main`, push, and **wait for *Check* to end well**.
4. Then tag that same commit, with a `v` before the version:

   ```sh
   git tag -a v1.1.0 -m v1.1.0
   git push origin v1.1.0
   ```

### 4. Propose it in Tisty

You open a pull request in [Tisty](https://github.com/rgment-dev/Tisty), from a copy of it
in your account, a fork. It adds two files in `community-plugins/<account>/<id>/`, and
touches nothing else. `<account>` is the owner of your plugin's repository, in lowercase, and
`<id>` is the one in your manifest.

1. In the folder of your plugin, ask for the three values that name it: the commit to
   build, the number of your repository and the number of its account, in that order.

   ```sh
   git rev-parse "v1.1.0^{commit}"
   gh api repos/<account>/<repository> --jq '.id, .owner.id'
   ```

2. Make the fork, and in it the folder with a copy of your manifest, with nothing changed:

   ```sh
   cd ..
   gh repo fork rgment-dev/Tisty --clone --default-branch-only -- --filter=blob:none --sparse
   cd Tisty
   git sparse-checkout set community-plugins
   git switch -c chore/my-plugin-1.1.0
   mkdir -p community-plugins/<account>/<id>
   cp ../my-plugin/manifest.json community-plugins/<account>/<id>/
   ```

3. Beside it, write `source.json` with those three values:

   ```json
   { "commit": "<its 40 characters>", "repositoryId": 123456789, "accountId": 1234567 }
   ```

4. Commit both files and push them. The message has to be written this way, in one line, or
   a check of Tisty refuses it:

   ```sh
   git add community-plugins
   git commit -m "chore(plugins): add <id> 1.1.0"
   git push -u origin chore/my-plugin-1.1.0
   ```

5. Open the pull request at this address, with your user of GitHub in it:

   ```text
   https://github.com/rgment-dev/Tisty/compare/main...<user>:Tisty:chore/my-plugin-1.1.0?expand=1&template=plugin.md
   ```

   **Its title is that same line,** `chore(plugins): add <id> 1.1.0`. Fill in what the text
   asks. Under **Evidence** it needs images, or a video, of the plugin working.

For another version, the fork is already there. Start a branch from the last `main` of
Tisty, and go on from the copy of the manifest:

```sh
git fetch upstream main
git switch -c chore/my-plugin-1.2.0 upstream/main
```

The message and the title are then `chore(plugins): update <id> to 1.2.0`.

[Tisty's guide](https://github.com/rgment-dev/Tisty/blob/main/community-plugins/README.md)
has the details.

**The first time, a bot asks you to accept the
[Plugin Creator Terms](https://github.com/rgment-dev/Tisty/blob/main/PLUGIN_TERMS.md).**
Your code stays yours. Read them, and reply yourself, in a comment, with exactly:

```text
I have read the Plugin Creator Terms and I hereby sign them
```

Once for each account is enough for all your plugins, until a new version of the terms.
Anyone else who wrote a commit of the pull request accepts them too.

## What happens next

You have nothing to start: the state *Community plugin* of your pull request says where
it is.

| | What | When |
| :-- | :-- | :-- |
| 1 | A moderator lets it run, with the label `plugin: run`. **Only for your first version,** if you change repository or account, or if you neither own the repository nor proposed its last version | When a person sees it |
| 2 | It waits its turn, and is built and checked | One at a time, from 1:00 to 7:00 in Chile |
| 3 | If it has to, it waits for [a moderator's approval](#when-a-moderator-has-to-approve) | When a person sees it |
| 4 | It goes into Tisty by itself | Within some 15 minutes |
| 5 | It is built and checked again here, signed, and gets its own release | Looked for every hour |
| 6 | Tisty's explorer offers it | When the person refreshes it |

**A new version** is steps 3 and 4 again, with a higher number. What was published never
changes: to correct anything, make another version.

### When a moderator has to approve

- Your first version asks for a **risky or critical permission**. `npm run check` tells
  which of yours are.
- A later one asks for a critical permission, for one it did not have, or for more with one
  it had.
- It comes from another repository or another account than before.
- You do not own the repository, as with an organization's, and did not propose its last
  version either.

The approval is of one commit. If you push another, it needs a new one, and so does a
version that was stopped after it.

## If it does not pass

### An automatic check stopped it

You get this comment in your pull request, and no more:

> An automatic check stopped this version. It may be for security, coherence or
> development reasons. Please check it and send it for review again.

It is the same text for everyone, and the reason is not given: it would also tell how to
get around the check. It is not a verdict on you. A person sees each case.

1. Look over the plugin, its `manifest.json`, its `README.md`, its `CHANGELOG.md` and the
   text of the pull request. Each has to say what the plugin really does.
2. Correct what you find, raise the version, and do step 3 again. Then bring the new
   `manifest.json` and `source.json` to the same pull request, with another commit, and
   put the new version in its title.
3. Wait: the new commit runs once a moderator puts the label again. It is the same in
   another pull request.

If you find nothing to correct, say so in a comment. A moderator can approve it as it is.

### It says something else

Open the details of the state *Community plugin*.

| What it says | What to do |
| :-- | :-- |
| The tag of its repository does not name that commit | Push the tag `v<version>`, or put its commit in `source.json` |
| Its repository is not the one, or not of the account, that `source.json` names | Ask for both numbers again, as in step 4 |
| Its `manifest.json` is not the one proposed | Copy it again from the commit of the tag |
| *Check* never ran on that commit, or did not end well | Commit to `main` before you tag, and see it green in *Actions* |
| That id is in another folder already | Choose another |
| That version was published already, or is not higher | Raise the version |
| Something did not answer, or was not run | Wait. It is tried again up to three times a day |
| Any other check failed | Correct the plugin, raise the version, and bring it to the same pull request |

Do not move a tag you already proposed: raise the version instead.

## Take it out

Open an issue in [Tisty](https://github.com/rgment-dev/Tisty/issues), or write to
<rgdevment@tisty.app> with `[PLUGIN]` in the subject. It stops being offered and can no
longer be downloaded, and stays on the computers that have it. Report the same way a plugin
that harms or lies.

## How it is kept safe

- The code of a plugin never runs where the keys are, nor in Tisty's repository.
- What is signed is the very package that was checked, built from the commit that was
  merged.
- The checks look for known problems and can miss others. They do not mean that Tisty
  endorses a plugin: its author answers for it.

[SECURITY.md](SECURITY.md) says what this protects, what it does not, and how to report a
vulnerability. [docs/versions.md](docs/versions.md) says all that happens to a version.

## Work on this repository

What is merged here decides what gets signed, so only its collaborators open pull
requests. For anything else, open an issue in
[Tisty](https://github.com/rgment-dev/Tisty/issues).

- [docs/versions.md](docs/versions.md): what a version goes through, and how to read its
  result and who signed it.
- [docs/design.md](docs/design.md): what each script does, and why it is done that way.
- [docs/setup.md](docs/setup.md): the keys, the environments and the settings, for the
  owner.
- [AGENTS.md](AGENTS.md): the rules for coding agents.

### What is here

- `src/`: the signer. It packs, signs and makes the index with Tisty's own
  code, from the commit in `tisty.commit`, so the app and this repository
  cannot disagree on a format.
- `scripts/`: each step a workflow takes, so it also runs outside of one.
- `officials.json`: whose account Tisty's own plugins are of, and the environment they
  are signed in.
- `.github/workflows/`: `proposals` finds what is proposed and `proposal` checks
  one, `watch` finds what was merged, `plugin` publishes one version, `check` is
  what both are held to, `index` signs the index and withdraws, and `trial` runs
  the whole road on Tisty's template with a key that is thrown away, and on
  broken copies that must not pass.

To run the trial on Linux, with Docker, Rust, Node 22 and minisign 2, and a clone of Tisty
at the commit in `tisty.commit`:

```sh
cargo test --locked
npm ci --ignore-scripts
TISTY=<tisty> node --test "scripts/*.test.mjs"
scripts/broken.sh <tisty> "$(mktemp -d)"
```

## License

[AGPL-3.0-only](LICENSE), like Tisty. Each plugin is under the license its
manifest names.
