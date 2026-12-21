# Security policy

## Reporting

**Do not open a public issue.** Write to <rgdevment@tisty.app>:

- a vulnerability in this repository, its workflows or its signer: subject
  `[SECURITY]`. *Report a vulnerability* in the *Security* tab works too, where
  it is offered;
- a plugin that does harm, or something other than it says: subject `[PLUGIN]`,
  with its name and version;
- a vulnerability in Tisty itself:
  [its own policy](https://github.com/rgdevment/Tisty/blob/main/SECURITY.md).

You will get an acknowledgement within 48 hours.

## What the design protects

- **The code of others never meets the key.** It runs in one job, in a
  container with no network, no privileges and nothing of the machine in sight.
  That job has no secret and a token that only reads. The job that signs builds
  only this repository's signer and reads the package as data.
- **What was checked is what is signed.** The fingerprint comes from a job that
  ran nothing of the plugin's, and each later job holds the package to it.
- **A run cannot choose its source.** Starting one only names a plugin. Its
  repository and commit are the ones merged in Tisty, and the commit has to be
  on a branch or a tag of that repository.
- **The key here can be replaced.** It is certified by a root that is never kept
  on GitHub. Tisty trusts the root.
- **What a proposal says before it is merged signs nothing.** Its result is only
  told. The version is built and checked again from what was merged.
- **No job shares a cache with another**, actions are pinned by commit, and
  images by digest.

## What it does not protect

- **A plugin that hides well.** The checks find known problems. What limits a
  plugin on a person's computer is Tisty: its isolation, and the permissions
  that person gave.
- **A dependency of the signer, or an action it is built with.** They are pinned
  and few, and they are trusted.
- **Someone who can push here.** They could change what gets signed. Only the
  owner can, and the environment that holds the key answers only to `main`.
- **A key that leaks, on a Tisty already installed.** Tisty can tell a key was
  taken back, but it does not receive that notice yet: it takes a new version.
