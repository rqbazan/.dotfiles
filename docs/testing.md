# Testing

How to check a change before it reaches a Mac: static checks in seconds, and `install.sh` on a throwaway macOS VM.
How the repo works and how to change it: [development](development.md).

## Run

From the repo root (its `mise.toml` is the project's own: tasks and the tools they use). Needs an Apple
Silicon Mac and about 30 GB free for the base image.

```bash
mise run check       # static, no VM, seconds: config/mise parses as each Mac, shellcheck, gitleaks, the runner's
                     # and the mock's checks and tests
mise run test:setup  # once: the test tools, the base macOS VM, the runner's and the fake 1Password's packages
mise run test:func   # install.sh twice on a throwaway VM without the apps (--skip packages), then func/: minutes
mise run test:e2e    # the same with everything, then func/ and e2e/: the test to pass before publishing
```

- `test:func` and `test:e2e` test both Macs, one after the other. `mise run test:func personal` tests one.
  `mise -C tests run smoke` only boots a VM and checks it's clean, without `install.sh`: a minute, no downloads.
- `--published` tests what a new Mac gets: the VM runs `curl -fsSL https://rcrd.space/mac/install.sh | bash`,
  which clones GitHub's `main`, instead of your working tree (the suites still come from it). Run it after
  pushing a change to `install.sh`, `post-bootstrap.sh` or `config/mise`, and before formatting a Mac.
  `TEST_INSTALL_URL` points it elsewhere.
- `--window` opens a window with the VM's desktop to watch it work; `--keep` leaves the VM running at the end.
  Without a window you can still look in with Screen Sharing: `open vnc://admin@<ip>` (password `admin`;
  `tart ip <vm>` gives the address).
- Each run leaves `tests/results/<date>-<mode>-<profile>/`: `report.html` to open, `report.xml`, and the
  logs.
- On a metered network, as macOS sees it (a phone's hotspot, or a network with Low Data Mode on), `test:func`,
  `test:e2e` and `test:setup`'s image pull stop before they download: the VM's `install.sh` downloads its tools,
  and on e2e the apps, through this Mac. `TEST_ALLOW_METERED=1` runs them anyway. It's checked once, when a run
  starts: a Mac that falls back to the hotspot during a run isn't caught.

## Files

| Path | What |
| --- | --- |
| `tests/mise.toml` | the tools (Tart, bats, junit2html, node, pnpm) and the tasks the root's `test:*` run |
| `tests/runner/` | the runner, a Node CLI (`src/cli.ts`): VM, fake 1Password, `install.sh` twice, suites, report. Its own tests (`test/`) need no VM |
| `tests/smoke.bats` | the runner's own check: the VM starts clean |
| `tests/func/` | suites for every run: what a Mac gets without the apps |
| `tests/e2e/` | suites only for e2e runs: what needs the apps |
| `tests/mocks/1password/` | the fake 1Password, a project of the `tests/` mise [monorepo](https://mise.jdx.dev/tasks/monorepo.html) |

## What a run does

1. Copies the working tree (what `.gitignore` lets through, uncommitted changes included) into a
   one-commit repo outside the project, which the VM clones.
2. Clones the base VM, grows its disk to 80 GB (the image's 50 leave too little free for the apps), boots it
   without a window, and mounts the copy and bats read-only and the results folder writable.
3. Reaches it over SSH with the image's default password (`SSH_ASKPASS`), without touching `~/.ssh`.
4. Starts the fake 1Password in the runner's own process, on the address the VM sees it at and a port the
   system picks.
5. Checks the VM is clean (`smoke.bats`), then runs `install.sh` twice, piped into bash as `curl | bash`
   does, under time limits (100 and 40 minutes). `func` passes it `--skip packages`.
6. Runs the suites inside the VM in one go (`func/`, plus `e2e/` on e2e runs), then deletes the VM.

## Harness-only behaviour

What the test does that a person at a new Mac doesn't:

- `NONINTERACTIVE=1` for Homebrew's installer, which would wait for Return.
- `DOTFILES_PROFILE` and a made-up `DOTFILES_OP_TOKEN` answer `install.sh`'s questions.
- Unlocks the login Keychain before `install.sh`: over SSH it's locked, in a person's session it isn't.
- Writes a `~/.claude/settings.json` with one key first, to check the `statusLine` merge keeps it.
- Gives mise's cache a disk of its own (a 40 GB sparse image, deleted with the VM), so the app installers it keeps
  (about 6 GB) stay off the VM's disk. It's formatted on this Mac first, so the VM mounts it at
  boot without asking. A shared folder doesn't work for it: it doesn't support the file locks mise takes.
- The VM has no Apple Account, so `MISE_SYSTEM_PACKAGES_MANAGERS=brew,brew-cask` leaves the App Store apps out:
  `mas install` would wait forever at its sign-in window. The warning about them is expected.
- Its SSH key comes from the fake 1Password, which makes a new pair each time it starts, so no private key
  lives in the repo.

## The fake 1Password

With `OP_CONNECT_HOST` and `OP_CONNECT_TOKEN` set, `op` talks to a 1Password Connect server, ahead of
`OP_SERVICE_ACCOUNT_TOKEN`. `tests/mocks/1password` is a fake one built with [emulate](https://emulate.dev):
it answers what `op read` and `op inject` ask, from `fixtures/vaults.json` (real names, fake values). It's a
Node project set up like the Variable Lab repos: pnpm and
[run-run](https://github.com/withvariablelab/dx/tree/main/run-run/cli) with Biome, oxlint and Vitest.

```bash
mise -C tests //mocks/1password:start   # serve it on 127.0.0.1:4100, then:
OP_CONNECT_HOST=http://127.0.0.1:4100 OP_CONNECT_TOKEN=x op read op://rcrd-dotfiles/vland-registry/url
```

A run doesn't use that task: the runner serves the mock in its own process (`serve()`, in `src/serve.ts`), and
closes it when the run ends.

The runner is a Node project set up the same way. Its tests cover what needs no VM, such as the VM count, the
commands sent to the guest, and two fake 1Passwords serving at once: `mise -C tests //runner:test`.

## Writing tests

- Put a check in `tests/func/` if it holds without the apps, in `tests/e2e/` if it needs them. A file named
  after a profile (`personal.bats`, `work.bats`) runs only for that Mac.
- Suites run inside the VM and `load ../helpers` (`tests/helpers.bash`): `terminal '…'` runs a command as a
  new terminal sees it, `bootstrap_status '<jq>'` queries `mise bootstrap status --json`, `op_read op://…` asks
  1Password (the fake one, in a run) for a value.
- The mounts are under `/Volumes/My Shared Files` (`dotfiles`, `bats`, `results`).

## Disk

- The base VM takes about 35 GB; `tart delete neo-base` removes it (`mise run test:setup` pulls it again).
  Only when no run is going: every run clones it.
- A profile run takes about 20 GB more while it runs (the VM's copy and the cache disk) and frees it at the end.
  With `--keep`, they stay until you delete the VM.
- `tart prune --entries=caches --older-than=0` drops Tart's downloaded images, and nothing else.
  `--entries=vms` deletes local VMs instead: neo-base and the ones other runs are using.

## Runs at the same time

Two runs, from two worktrees or two sessions, can share this Mac, within these limits:

- macOS runs at most two macOS VMs at once. The runner counts the running ones before it clones, and stops while
  two run; a third that starts anyway (two runs started together) gets no IP.
- Each run serves its own fake 1Password, with its own worktree's fixtures and SSH key, in its own process and on
  a port the system picks, so two runs never share one. Its `emulate.log` says where it is.
- The two VMs share the CPU and disk: the second install's time limit (`idempotency.bats`) can fail from that
  alone. Rerun it alone before reading it as a regression.
- A run copies the working tree when it starts, and the runner loads its code then too: later edits, the
  runner's included, aren't in it.
- A new worktree needs no step of its own: `mise run check` and every run first install the runner's and the
  mock's packages from their lockfiles.
- Delete a VM only if it's yours (its name ends with your run's stamp).
