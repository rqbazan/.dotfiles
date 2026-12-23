# Usage

What a Mac set up from this repo gives you day to day, and how to use it. Setting one up: the [README](../README.md)
and the [runbook](runbook.md). Changing what it gets: [development](development.md).

## Projects

Every project lives in `~/Developer`, and nothing is cloned until you need it:

- **Home repos**, where the work on some owners starts, at `~/Developer/<repo>`.
- **Every other repo** in its owner's folder: `~/Developer/<owner>/<repo>`.

| Mac | Home repos (`DEVELOPER_HOMES`) | Owners (`DEVELOPER_OWNERS`) |
| --- | --- | --- |
| personal | `rqbazan/vland`, home to variableland and withvariablelab | `rqbazan variableland withvariablelab` |
| work | in `config/mise/config.local.toml`, only on that Mac ([runbook](runbook.md#after-the-command)) | the same |

The owners' folders exist from the first bootstrap; the repos appear as you ask for them. A home's name can't be an
owner's, nor another home's, since they'd share a folder: rqbazan's home would be, say, `rqbazan/rcrd`.

`dev` goes to a repo, and clones it over SSH the first time:

| Command | Goes to |
| --- | --- |
| `dev` | `~/Developer` |
| `dev vland` | that home repo, `~/Developer/vland` |
| `dev variableland/www` | `~/Developer/variableland/www` |
| `dev dx` | the checkout of `dx` already here or, if there's none, the one owner on GitHub that has it; when two have it, it asks which |

TAB completes the homes and the checkouts, and once `gh auth login` is done, every repo of the owners on GitHub
(cached for a day in `~/.cache/dev`). No list of repos is kept in this repo, so the work Mac's stay private.

## Finder

The sidebar's Favorites are Developer, Screenshots, Pictures, Downloads, Documents, Applications and Desktop, in that
order. Every bootstrap sets them again: a favorite added by hand goes away, so add it to the list in
`scripts/post-bootstrap.sh` instead. Screenshots go to `~/Pictures/Screenshots`.

## Look

[Vesper](https://github.com/raunofreiberg/vesper) in dark mode and Ayu Light in light mode, following the system where
the tool allows it; [JetBrains Mono](https://www.jetbrains.com/lp/mono/) as the font.

## Files from the repo, and secrets

- Config files are symlinks into `~/.dotfiles`: editing `~/.zshrc` edits `config/zsh/zshrc`. Commit and push from
  one Mac, then update the other ([runbook](runbook.md#keep-a-mac-up-to-date)).
- Secrets come from 1Password on every bootstrap: `~/.env`, `~/.ssh/id_ed25519` and, on the personal Mac,
  `~/.npmrc`. Don't edit them by hand, since the next bootstrap rewrites them
  ([runbook](runbook.md#change-or-add-a-secret)).
