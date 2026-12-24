# Security policy

## Reporting

**Do not open a public issue.** Write to <rgdevment@tisty.app>:

- a vulnerability in this repository, its workflows or its signer: subject
  `[SECURITY]`. *Report a vulnerability* in the *Security* tab works too, where
  it is offered;
- a plugin that does harm, or something other than it says: subject `[PLUGIN]`,
  with its name and version;
- a vulnerability in Tisty itself:
  [its own policy](https://github.com/rgment-dev/Tisty/blob/main/SECURITY.md).

You will get an acknowledgement within 48 hours.

## What the design protects

- **The code of others never meets the key.** It runs in one job, in a
  container with no network, no privileges and nothing of the machine in sight.
  That job has no secret and a token that only reads, and the one that repeats the
  tests of a risky plugin is the same. The job that signs builds only this
  repository's signer and reads the package as data.
- **A green check is not taken at its word.** Nothing is signed without a proof,
  signed by GitHub, that a workflow of this repository, at a commit it takes, ran
  the tests on that very commit of that very repository, on machines of GitHub's.
- **What was checked is what is signed.** The fingerprint comes from a job that
  ran nothing of the plugin's, and each later job holds the package to it.
- **A run cannot choose its source.** Starting one only names a plugin. Its
  repository and commit are the ones merged in Tisty, and the commit has to be
  on a branch or a tag of that repository.
- **Only one kind of signature counts.** The list of keys, the index and each
  package carry an SLH-DSA one, meant to hold against a quantum computer too, and
  Tisty refuses any other kind before it looks at it. What is signed names what it
  is and the key that signs it.
- **The key here can be taken back.** A root that is never kept on GitHub signs
  the list of keys Tisty goes by: which one signs, until when and which leaked.
  Tisty is built with two roots, one of them a spare.
- **An installed Tisty takes no plugin of Tisty's own from here.** It refuses a seal
  over one of its ids, whoever signed it. Only a build of Tisty reads one, and it
  names the exact package it takes.
- **Tisty's own plugins are signed apart.** In an environment that asks a person for
  each version, which no other job reaches, and with a key of their own if the list
  names one. The approval is read again from GitHub before signing, and with none, or
  if it cannot be read, nothing is signed.
- **Nothing is signed while `main` is not held.** The signer asks GitHub whether its
  rules stop others from changing this repository.
- **Who signed what stays written.** Each signature leaves a file that is never written
  again: what was checked, who proposed it, who approved it and with which key.
- **A plugin stays its author's.** Its repository is held by the number GitHub
  gives it, its author by the one of their account and each version by its tag.
  Passing either to another needs a moderator.
- **What a proposal says before it is merged signs nothing.** Its result is only
  told. The version is built and checked again from what was merged.
- **No job shares a cache with another**, actions are pinned by commit, and
  images by digest.

## What it does not protect

- **A plugin that hides well.** The checks find known problems. What limits a
  plugin on a person's computer is Tisty: its isolation, and the permissions
  that person gave.
- **An author who fakes their own tests.** Their code runs beside what measures
  it. The proof says which workflow ran and where, not that the tests are honest.
- **A dependency of the signer, or an action it is built with.** They are pinned
  and few, and they are trusted.
- **Someone who can push here.** They could change what gets signed. Only the
  owner can, and the environments that hold the keys answer only to `main`.
- **The owner's account, if it is stolen.** It approves, changes the code and reaches
  the keys on GitHub. What is left is a root, which is not there and takes them back.
- **A key that leaked, on a Tisty that asks for nothing.** A new list reaches it
  with its daily look for a version, or when the person refreshes the explorer.
  One with that look turned off, or from the Microsoft Store while its catalog
  answers, hears of it only by the explorer or with its next version. If neither
  happens, what limits a stolen key is the day it runs out, a year at most.
- **A root that leaks.** It takes a new version of Tisty.
