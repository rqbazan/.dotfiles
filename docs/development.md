# Development

How the repo works and how to change it. Testing a change: [testing](testing.md). What a Mac gets and how to use it:
[usage](usage.md). The manual steps on a Mac: [runbook](runbook.md).

## How it works

`install.sh` installs Homebrew and mise, stores the profile and the 1Password token, then runs
`mise bootstrap`. From then on the repo lives at `~/.dotfiles`, and `~/.config/mise` is a symlink to
`~/.dotfiles/config/mise`: the repo's config is the Mac's global mise config.

| What | Declared in | Applied by |
| --- | --- | --- |
| Apps, fonts and a few CLIs (Homebrew), App Store apps (mas) | `[bootstrap.packages]` | `mise bootstrap` |
| Runtimes and CLIs, at pinned versions, checked against the lockfiles | `[tools]` | `mise bootstrap` |
| macOS settings (Dock, Finder, `defaults`) | `[bootstrap.macos.*]` | `mise bootstrap` |
| oh-my-zsh, powerlevel10k, zsh-autosuggestions | `[bootstrap.repos]` | `mise bootstrap` |
| Config files, symlinked into `~` | `[dotfiles]` | `mise bootstrap`, `mise dot apply` |
| Secrets, `~/Developer`'s folders, Finder's favorites, druk's themes, App Store apps on a new Mac | `scripts/post-bootstrap.sh` | `[tasks.bootstrap]`, at the end |
| What only one Mac gets | `config.<profile>.toml` | when that profile is active |

## Layout

| Path | What |
| --- | --- |
| `install.sh` | the entry point of the curl command |
| `config/mise/config.toml` | the shared recipe |
| `config/mise/config.{work,personal}.toml` | each profile's packages, tools, settings, `DOTFILES_PROFILE` and 1Password vault |
| `config/mise/miserc.local.toml` | this Mac's profile; written by `install.sh`, not committed |
| `config/mise/mise.lock`, `mise.{work,personal}.lock`, `locks/` | each tool's URL and checksum, and the npm and pipx tools' dependencies; written by `mise run lock`, never by hand |
| `config/<tool>/` | config files, symlinked into `~` |
| `config/secrets/{shared,<profile>}/<name>.tpl` | templates of secret files: `op://` references, never values |
| `scripts/post-bootstrap.sh` | what mise can't declare |
| `scripts/update.sh` | behind `mise run update`: bumps the tools of `config/mise`; never runs on a Mac's bootstrap |
| `scripts/finder-favorites.swift` | sets Finder's sidebar Favorites; `post-bootstrap.sh` names them |
| `config/dev/dev-path` | behind `dev`: where a repo lives under `~/Developer`, cloned the first time |
| `mise.toml` | the project's tasks (`check`, `lock`, `update`, `test:*`) and the tools they use |
| `tests/` | the VM tests and their fake services |

## Make a change

| To add | Do |
| --- | --- |
| a Homebrew package or cask | `mise bootstrap packages use brew:<name>` (or `brew-cask:<name>`); stays `latest` |
| a tool, or a new version | write it in `config.toml`, always exact (a profile-only tool in `config.<profile>.toml`); `mise run lock`; `mise bootstrap`, which also pins an npm package's provenance in the lockfile; commit the lockfiles with it. Before `mise run lock`, mise refuses to install it, `mise use -g` too |
| every tool's newest version | `mise run update` (`--dry-run` to look first): see [Updates](#updates) |
| a config file | move it into `config/<tool>/` and add a line under `[dotfiles]` |
| a secret | see [Secrets](#secrets) |
| a home repo or a GitHub owner | a word in `DEVELOPER_HOMES` or `DEVELOPER_OWNERS` of `config.personal.toml` (the work Mac's: its `config.local.toml`, never committed); a home's name can't be an owner's ([usage](usage.md#projects)) |
| a Finder favorite | the `favorites` list in `post-bootstrap.sh`: Finder gets exactly that list |
| a step in `post-bootstrap.sh` | safe to repeat; report failures with `warn` (the script always exits 0); run tools with `mise exec <tool> --`; never export `op_token` |

A file that already exists on a Mac is never overwritten silently: rerun with `--force-dotfiles`.

## Check without applying

```bash
mise -E personal bootstrap status     # what differs from the repo
mise -E personal bootstrap --dry-run  # what a run would do
mise -E personal dot status           # only the symlinks
```

- On a Mac that doesn't use this config yet, prefix them with `MISE_CONFIG_DIR=$PWD/config/mise`.
- Turn auto-install off before `mise exec` against this config (`MISE_EXEC_AUTO_INSTALL=false
  MISE_AUTO_INSTALL=false`), or mise first installs every missing tool of the recipe.

## Secrets

| Vault | Holds | Set in (`DOTFILES_OP_VAULT`) |
| --- | --- | --- |
| `rcrd-dotfiles` | every secret of the personal Mac | `config.personal.toml` |
| `work-dotfiles` | every secret of the work Mac | `config.work.toml` |

- A Mac reads one vault. What both Macs use (the `github` SSH key, `context7`) is an item in each: change it in
  both.
- Each Mac has a read-only service account for its vault: `dotfiles-personal` or `dotfiles-work`.
  `install.sh` keeps its token in the Keychain item `dotfiles-op` (`DOTFILES_OP_KEYCHAIN_ITEM`).
- `config/secrets/shared/<path>.tpl` (for both Macs) and `config/secrets/<profile>/<path>.tpl` become `~/.<path>` (mode 600) on
  every bootstrap, before the steps that use them: `env.tpl` → `~/.env`, `ssh/id_ed25519.tpl` →
  `~/.ssh/id_ed25519`. `post-bootstrap.sh` keeps a list of what it wrote
  (`~/.local/state/dotfiles/secret-files`); any other file in the way is hand-made, and is kept once as
  `~/.<path>.before-dotfiles`. A template that allows comments starts with one saying it's generated.
- The GitHub SSH key is the `github` item (type SSH Key) of each vault; its public key is on GitHub for both
  authentication and signing. `?ssh-format=openssh` makes `op` write the private key in OpenSSH's format.
- **To add a secret:** create the item in 1Password (title and field as the template will name them; in both
  vaults for a `shared` template), add
  the line, for example `export FOO="{{ op://$DOTFILES_OP_VAULT/foo/credential }}"`, add a fake value to
  `tests/mocks/1password/fixtures/vaults.json`, then `mise run bootstrap`.
- A service account can't change its vaults: for another vault, create a new one
  (`op service-account create <name> --vault <vault>:read_items …`) and replace the token.

## Updates

Homebrew's and the App Store's packages are `latest`: the repo has no version of theirs to keep. Most apps update
themselves; `mise bootstrap packages upgrade` moves the rest. The tools of `[tools]` only move when their line
does, Claude Code included (`DISABLE_UPDATES`):

- `mise run update` writes each tool's newest release within its major version in `config/mise`, then runs
  `mise run lock` and `mise run check`. It installs nothing and commits nothing; `--dry-run` only reports. A new
  major is reported and left for a bump by hand; `keep` in `scripts/update.sh` names the tools held tighter
  (pnpm never moves, python and go only within their minor version).
- `.github/workflows/update.yml` runs it every Monday and opens, or refreshes, the pull request of the
  `chore/update-tools` branch. GitHub can't run the VM tests: before merging, `mise run test:func` on that
  branch. Then each Mac takes it with `mise bootstrap --update`.
- The tools of `mise.toml` and `tests/mise.toml` are not covered: bump them by hand.

## Maintenance notes

- **Zed, druk:** they rewrite their own config files, which are symlinks into the repo. Review and commit
  those changes.
- **Ardia:** it reads `~/.config/ardia/config.json` and never writes it. `config/ardia/config.json` holds only
  what differs from Ardia's defaults, and wins over Ardia's UI. Every setting and its default:
  `~/Library/Application Support/com.ardia.browser/config-schema/config.schema.json`.
- **SSH:** GitHub's host keys are a mise block in `~/.ssh/known_hosts` (from `config/ssh/known_hosts.github`),
  so a new Mac doesn't ask to trust github.com; ssh keeps writing its own lines around it. If GitHub ever
  rotates them, refresh the file from `gh api meta --jq '.ssh_keys[]'` and check the fingerprints on
  docs.github.com.
- **Finder:** macOS has no command for the sidebar. `scripts/finder-favorites.swift` uses LSSharedFileList,
  deprecated since 10.11 but still what Finder keeps its list with (checked on macOS 26, also over SSH). Swift
  retains `kLSSharedFileListItemLast` and crashes, so the script calls the insert as C does. Recents and Shared are
  another section, left alone. If a macOS drops the API, the bootstrap warns.
- **Claude Code:** `~/.claude` is its own. Only the status line script and the `statusLine` key of
  `settings.json` (merged) come from here.

## Conventions

- Everything mise can install goes through mise, at an exact version, and installs only what the lockfiles
  record (`[tool_config] locked`). Homebrew can't pin: `latest`.
- A tool's config uses the Mac's look ([usage](usage.md#look)): Vesper in dark mode, Ayu Light in light mode,
  following the system where the tool allows it, and JetBrains Mono.
- gitleaks runs before each commit and push (lefthook). `post-bootstrap.sh` installs the hooks; by hand:
  `mise exec lefthook -- lefthook install`. GitHub runs `mise run check` on each push to `main` and each pull
  request (`.github/workflows/check.yml`), and its ruleset only takes signed commits on `main`, never a force
  push. Actions are pinned by commit SHA.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `type(scope): summary`,
  for example `feat(zsh): …`, `fix(install): …`, `test: …`, `docs: …`, `chore(deps): …`.

## Tests

`mise run check` before each commit (seconds, no VM); `mise run test:func personal` for a change to `install.sh`,
`scripts/` or `config/mise`. Everything else, the VM included: [testing](testing.md).

## Publishing

`rcrd.space/mac/install.sh` redirects to `https://raw.githubusercontent.com/rqbazan/.dotfiles/main/install.sh`.
