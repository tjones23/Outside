---
name: publish
description: Publish Outside to the production server by running publish.command from the main checkout. Checks that the work being published is on main first, and can open and merge a PR for it, or point the publish at a different server.
argument-hint: "[pr | merge] [server=user@host] [save]"
disable-model-invocation: true
---

# /publish

Run `publish.command` to deploy GitHub's `main` to the production server. The
script itself refuses to run unless its checkout is on `main`, clean, and not
behind `origin/main`; this skill gets the repo into that state first (or asks),
then runs it and reports the result.

## Arguments

Parse `$ARGUMENTS` (any order, case-insensitive). Anything not listed here:
ask what was meant rather than guessing.

| Argument | Meaning |
| --- | --- |
| `pr` | If the current checkout has work that isn't on `main`, commit it, push it, and open a PR. Then **stop** before publishing, because the PR isn't merged. |
| `merge` | Same as `pr`, then merge the PR (merge commit, like the repo's other PRs), update the main checkout, and publish. Implies `pr`. |
| `server=user@host` | Publish to this server instead of the one in `.publish.local`, for this run only. |
| `save` | With `server=…`: also write it to `.publish.local` so later publishes use it. |

The user typing `merge` is their go-ahead to commit, push, open and merge the
PR. Without `pr`/`merge`, never commit, push, open or merge anything without
asking first.

## Step 1 — Find the checkouts

```bash
git rev-parse --show-toplevel                       # the current checkout
git worktree list --porcelain                       # the first "worktree" line is the main checkout
```

Call the first worktree path `MAIN` (it is where `publish.command` and
`.publish.local` live; `.publish.local` is gitignored, so worktrees don't have
it). Publishing always runs from `MAIN`, never from a worktree.

## Step 2 — Is the current checkout's work already on main?

In the current checkout:

```bash
git rev-parse --abbrev-ref HEAD
git status --porcelain --untracked-files=no         # tracked changes only
git fetch --quiet origin main
git log --oneline origin/main..HEAD                 # commits not on GitHub's main
```

The checkout is **ready** when it is on `main` (or, in a worktree, has no
commits beyond `origin/main`) **and** has zero tracked changes. Untracked
files don't count here, but mention any that look like they belong in the
change.

If it is ready, go to Step 4.

## Step 3 — Not ready: PR first, or ask

Summarize what is not on main: the branch name, the count of commits ahead of
`origin/main`, and the changed tracked files.

**If `merge` or `pr` was given**, do it:

1. If on `main` itself with tracked changes, create a branch first
   (`feature/<short-slug>`, or `bug/<short-slug>` for a fix). Never commit
   straight to `main`.
2. Commit the tracked changes (stage only tracked, changed files —
   `git add -u` — plus untracked files only if the user confirms them). Write
   a short imperative subject in the repo's style, from the diff.
3. `git push -u origin <branch>`.
4. If a PR for the branch already exists (`gh pr view --json number,url,state`),
   reuse it; otherwise `gh pr create --base main --fill` (edit the body to a
   short summary of the change).
5. With `pr` only: give the PR link and stop. Say `/publish merge` (or merging
   it and running `/publish`) will finish the job.
6. With `merge`:
   - If the PR has checks (`gh pr checks <n>`), wait for them; if any fail,
     stop and report — don't merge.
   - If it isn't mergeable (conflicts), stop and report.
   - `gh pr merge <n> --merge`. Do **not** pass `--delete-branch`: the branch
     may be checked out in a worktree.
   - Go on to Step 4.

**If neither was given**, ask with AskUserQuestion (one question, options
in this order):

- **Create PR, merge, then publish** — do the `merge` path above.
- **Create PR only** — do the `pr` path above and stop.
- **Publish main as it is** — skip this checkout's work; publish what is
  already on GitHub's `main`.
- **Cancel** — stop.

## Step 4 — Get the main checkout ready

In `MAIN`:

```bash
git -C "$MAIN" rev-parse --abbrev-ref HEAD
git -C "$MAIN" status --porcelain
git -C "$MAIN" fetch --quiet origin main
git -C "$MAIN" log --oneline HEAD..origin/main     # behind?
git -C "$MAIN" log --oneline origin/main..HEAD     # ahead (unpushed)?
```

- Not on `main` → stop and tell the user; don't switch branches in their main
  checkout for them.
- Any output from `git status --porcelain` (tracked **or untracked** —
  `publish.command` refuses on either) → stop, list the files, and ask the
  user how to handle them. Don't stash, discard, or commit them yourself.
- Behind → `git -C "$MAIN" pull --ff-only`. If that fails, stop and report.
- Ahead → these local commits will be pushed to GitHub's `main` by the
  script. List them and confirm with the user before going on, unless they
  are exactly the PR merge you just did.

## Step 5 — Server

Read `$MAIN/.publish.local` to learn the configured `PUBLISH_SERVER` (and
`PUBLISH_KEY`, if set). Tell the user which server this will publish to.

- `server=user@host` given → pass it for this run as
  `PUBLISH_SERVER=user@host` in the environment (the environment wins over
  `.publish.local`). If `save` was also given, update the `PUBLISH_SERVER=`
  line in `$MAIN/.publish.local` (create the file if missing, keep any other
  lines), and say it was saved.
- No `.publish.local` and no `server=` → ask the user for the server
  (`user@host`) and whether to save it, then continue as above.
- Check the key exists (`PUBLISH_KEY`, default `~/.ssh/outside_publish`);
  if not, stop and say so.

`server=` only changes where the script connects; the server end still has to
have this machine's publish key in its `authorized_keys` with the fixed
command described at the top of `publish.command`. If the connection is
refused with an auth error, say that's the likely cause.

## Step 6 — Publish

Run the script from `MAIN`, with stdin from `/dev/null` (so it doesn't wait for
a keypress) and in the background, since the server's rebuild can take
several minutes:

```bash
cd "$MAIN" && [PUBLISH_SERVER=user@host] ./publish.command < /dev/null
```

Use Bash with `run_in_background: true` and wait for its completion
notification; don't poll.

If it fails because ssh needs a passphrase or host-key confirmation (it has
no terminal here), tell the user and offer to run it in their Terminal panel
instead (`run_in_terminal` with cwd `MAIN` and command `./publish.command`).

## Step 7 — Report

Report plainly:

- The commit published (`git -C "$MAIN" rev-parse --short HEAD`) and the server.
- `✓ Published.` or the script's failure line plus the relevant tail of
  its output (the server streams its rebuild log back).
- The PR link, if one was opened or merged.
- If the work came from a worktree branch that is now merged, mention the
  branch can be cleaned up — don't delete it yourself.
