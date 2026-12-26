# Tisty plugins

This repository builds, checks, signs and publishes the plugins that
[Tisty](https://github.com/rgment-dev/Tisty) offers in its directory. Plugins arrive
with Tisty 1.61, which is being tested.

## Publish your plugin

A plugin is never proposed here: its code stays in a repository of yours, and you
propose it in Tisty's, with a pull request.

| To… | Read |
| :-- | :-- |
| Create a plugin | [Create your first plugin](https://github.com/rgment-dev/Tisty/blob/main/docs/plugins/en/first-plugin.md) |
| Know what is accepted | [Rules for plugins](https://github.com/rgment-dev/Tisty/blob/main/docs/plugins/en/rules.md) |
| Prepare a version | [Prepare your plugin](https://github.com/rgment-dev/Tisty/blob/main/docs/plugins/en/prepare.md) |
| Propose it | [Propose your plugin](https://github.com/rgment-dev/Tisty/blob/main/docs/plugins/en/propose.md) |
| Follow its review, or see why it does not pass | [Review](https://github.com/rgment-dev/Tisty/blob/main/docs/plugins/en/review.md) |
| Update or withdraw it | [New versions and withdrawal](https://github.com/rgment-dev/Tisty/blob/main/docs/plugins/en/versions.md) |

If a plugin causes harm or does something other than what it says, write to
<rgdevment@tisty.app> with `[PLUGIN]` in the subject. Do not open a public issue.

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
