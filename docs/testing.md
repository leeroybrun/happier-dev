# Testing and landing

Work in the shared checkout `0.3`, together with everybody else.

## 1. Run the test for what you change

```sh
apps/stack/bin/hstack-exec -- pnpm --dir apps/cli exec vitest run src/a.test.ts
```

- Name the files. Write the test first, see it fail, repair the code, see it pass.
- Runs take turns, and one starts when enough memory is free at that moment. One that grows past its own limit is stopped and says so. Start one at a time.
- If somebody else's unfinished edit breaks your test, tell them and test another part meanwhile.
- `<command> | tail` hides a failure. Put `set -o pipefail;` before it.

## 2. Land it

```sh
node scripts/git/commitFromPrivateIndex.mjs --message-file message.txt -- <your files>
```

- Land small and often. Only the named files land. Other people's open edits stay as they are.
- A file that also holds somebody else's edit: land your part with `--patch-file part.patch` (from `git diff`) instead of the files.
- `Lines you changed also changed in v0.3`: put both changes in the file and land it with `--merged <file>@<commit>`, as the refusal says.
- `This would undo what others landed`: your copy is older than v0.3. Put your change into the newest version. Use `--merged` only when these lines shall go.
- The message follows Conventional Commits and has a `Lane:` line. It names no AI as author.
- `--catch-up` brings a checkout to the newest version. `--dry-run` only checks.
- It refuses what looks like a key or token, changes to a landed migration, a new file that a landed file imports by its relative path but that isn't named, and a new dependency without its lockfile entry (`pnpm install --lockfile-only`). It doesn't check that the code loads or that its tests pass: that is yours, before you land.

## 3. See what broke after landing

Types, generated files and the tests that a change touches are checked on what has landed: mostly within minutes, the types of an app about every two hours.
The result, with the commit that broke something, is in `.project/tmp/P03-ASSESS-1223/LANDED.md` of the `0.3` folder.
It also names what was not read yet. Land without waiting for an app's types: your own check of an app needs a large place and often waits an hour. For a change in `packages/`, check that package first (4).
Whoever broke it repairs it first. Don't land generated files yourself: they follow within minutes.

## 4. Run something heavy on another computer

```sh
apps/stack/bin/hstack-exec --worker -- pnpm --dir apps/server run test:db-contract
```

- It takes your open edits along, prints the output here and cleans up after itself. `--target=<name>` picks the computer.
- `OUT OF MEMORY` (exit code 137) means the run reached its memory limit; it says nothing about your test.
  Runs that name their tests and type checks of one package get 8 GB, others 16. `--large` gives a run 20 GB on another computer and 16 on this one; it may wait longer for a place.
- For builds, browsers, containers, whole groups, and once before landing a database, encryption, access or payment change.
- A patch on a commit, without your open edits and without a worktree of its own:
  `apps/stack/bin/hstack-exec --base=<commit> --patch=<file> -- pnpm --dir apps/cli exec vitest run src/a.test.ts`.
  Repeat `--patch` for several. `--base` alone shows whether a failure was there before.
  Built packages are not there: run the CLI's integration tests with `vitest.source.integration.config.ts`; it builds only what a test needs, as named in `apps/cli/src/test-setup.integration.ts`. `vitest.integration.config.ts` first builds everything.
- `--repo=<folder>` runs a command in another worktree of this repository. One without `node_modules` uses the packages of the main checkout.
- To check types yourself: `apps/stack/bin/hstack-exec --worker -- pnpm --dir <package> run typecheck`. Always use the repository's scripts or `pnpm run tsc`, never a bare `tsc`.

## 5. Look at it

The development Stack `main-live` shows open edits. Try your change there like a person would.
Reload the page before you judge: a tab that was open can stop taking changes, and says so only in the browser's console.
Its Home gathers everybody's edits for up to two minutes before it restarts. If you are waiting for yours: `touch ~/.happier/stacks/main-live/reload-now`. The file goes when that reload is over; what failed stands in `reload-failed` beside it.

For a longer try that nobody interrupts, start a Home of your own on a worker. It shows landed code only, and `refresh` restarts just what your landing changed, in about half a minute:

```bash
apps/stack/scripts/qa/app-seat.sh start --owner=<lane> --only=home <label>
apps/stack/scripts/qa/app-seat.sh refresh --owner=<lane> --target=<worker> <label>
apps/stack/scripts/qa/app-seat.sh stop --owner=<lane> <label>
```

Test computers and the other options: `apps/stack/AGENTS.md`, "QA".

## Which tests

| Script | What it runs |
|---|---|
| `test` | unit tests |
| `test:integration` | several real parts of one app |
| `test:e2e:core:fast`, `test:e2e:core:slow` | Home, CLI and daemon together |
| `test:e2e:ui` | the App in a browser with a real Home |
| `test:db-contract:docker` | PostgreSQL and MySQL |
| `test:agents` | Agents and Providers |
| `test:affected -- <files>` | the tests that reach these files |

GitHub runs four journeys for every product change: sign in, connect a computer, send and read a reply, reconnect.

Test what a person or caller gets, not how the code is built. Replace only what is outside the process. Leave no skipped tests behind. In browser tests, find controls by `testID` and wait until they are enabled.

Phones, voice and native modules: [Checks on real devices and media](device-checks.md).
