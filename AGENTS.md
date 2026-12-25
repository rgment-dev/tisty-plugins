# Rules for coding agents

The same rules as for people. The person you work for answers for what you send.

1. **A plugin is never proposed here.** It goes to
   [Tisty](https://github.com/rgment-dev/Tisty/blob/main/community-plugins/README.md).
   The [README](README.md#publish-your-plugin) says how, step by step.
2. **Only collaborators open pull requests.** For anyone else, draft an issue of
   Tisty for the person to open.
3. **Read [docs/design.md](docs/design.md) before you change anything.** What it says
   must stay true, stays true.
4. **Never touch a key, a secret, an environment or a variable,** nor ask for one.
   Never start a workflow that signs, publishes or withdraws, and never turn one on.
5. **`moderators.json`, `officials.json`, `withdrawn.json` and `orders.commit` are the
   owner's.** They say who approves, whose Tisty's own plugins are, what is withdrawn and
   which orders the review reads.
6. **A job that signs never runs the code of others.** Nor does one with a secret, or
   with a token that can write. What such code leaves is read as data.
7. **Loosen no check to make something pass.** What could not be read or did not run is
   never told as passed, and nothing is signed on a doubt.
8. **Pin each action to a full commit,** with its version in a comment, and each image
   to its digest.
9. **No comments in the code.** What is not plain from it goes in `docs/design.md`.
10. **Do only what was asked.** No refactors, renames, formatting or dependencies on
    the way.
11. **Test before the pull request, and invent nothing.** Say what you ran, on which
    system, and what you could not run.
12. **One-line commits in English:** `type(scope): change`, 112 characters at most.
    Branches are `kind/what`, in lowercase, from the latest `main`.
13. **Name no tools** in the branch, the commits or the pull request. No co-authors,
    signatures or session links. Add no settings, plans or notes of your own.
14. **Vulnerabilities are private:** see [SECURITY.md](SECURITY.md). So is what the
    automatic review looks for and why it stopped a version: never write it here, in a
    log, a result, a commit or a pull request.
15. **Only the owner edits this file.**

## Checks

```sh
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
npm ci --ignore-scripts
TISTY=<tisty> node --test "scripts/*.test.mjs"
```

`<tisty>` is a clone of Tisty at the commit in `tisty.commit`. On Windows most tests
of the scripts are skipped, so run them on Linux or macOS too.
