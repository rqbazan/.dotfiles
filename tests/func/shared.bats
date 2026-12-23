#!/usr/bin/env bats
# Runs inside the VM after install.sh ran twice. What every Mac gets, whatever its profile, apps aside.

load ../helpers
bats_require_minimum_version 1.5.0 # run --separate-stderr

@test "install.sh succeeded both times" {
  [ "$(cat "$RESULTS/install-1.exit")" = 0 ]
  [ "$(cat "$RESULTS/install-2.exit")" = 0 ]
}

@test "the repo is a checkout at ~/.dotfiles, and it is mise's global config" {
  git -C ~/.dotfiles rev-parse --is-inside-work-tree
  [ "$(cd ~/.config/mise && pwd -P)" = "$(cd ~/.dotfiles/config/mise && pwd -P)" ]
  grep -qF "\"$DOTFILES_PROFILE\"" ~/.dotfiles/config/mise/miserc.local.toml
}

@test "every tool in config/mise is installed" {
  run bootstrap_status '.tools[] | select(.state != "installed") | "\(.tool) \(.state)"'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "every dotfile is in place" {
  run bootstrap_status '(.dotfiles.files[] | select(.state != "applied") | "\(.target) \(.state)"),
    (.dotfiles.edits[] | select(.state != "applied") | "\(.path) \(.state)")'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "every macOS setting is set" {
  run bootstrap_status '.macos_defaults.entries[] | select(.state != "set") | "\(.domain) \(.key) \(.state)"'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "oh-my-zsh and its plugins are cloned" {
  run bootstrap_status '.repos[] | select(.state != "current") | "\(.path) \(.state)"'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "a new terminal opens without errors" {
  run script -q /dev/null zsh -lic exit
  [ "$status" -eq 0 ]
  if grep -qiE 'error|not found|no such file|insecure' <<<"$output"; then
    echo "$output"
    false
  fi
}

@test "a new terminal has every command" {
  # shellcheck disable=SC2016 # expands in that zsh
  run terminal 'for c in mise node bun pnpm gh lazygit hunk gitleaks op claude opencode herdr druk pi; do
    command -v $c >/dev/null || echo "missing: $c"; done'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "git pages with hunk" {
  [ "$(git config --get core.pager)" = "hunk pager" ]
}

@test "secret files come from 1Password, private" {
  private ~/.env
  grep -qxF "export CONTEXT7_API_KEY=\"$(op_read "op://$(vault)/context7/credential")\"" ~/.env
  if grep -q 'op://' ~/.env; then false; fi
}

@test "the GitHub SSH key comes from 1Password, and git signs with it" {
  [ "$(stat -f %Lp ~/.ssh)" = 700 ]
  private ~/.ssh/id_ed25519
  [ "$(ssh-keygen -y -f ~/.ssh/id_ed25519 | cut -d' ' -f1-2)" = "$(cut -d' ' -f1-2 ~/.ssh/id_ed25519.pub)" ]
  [ "$(git config --get user.signingkey)" = "$HOME/.ssh/id_ed25519.pub" ]
  repo="$BATS_TEST_TMPDIR/signed"
  git init -q "$repo"
  git -C "$repo" commit -q --allow-empty -m signed # commit.gpgsign is on: this fails if it can't sign
  git -C "$repo" cat-file commit HEAD | grep -q 'BEGIN SSH SIGNATURE'
}

@test "github.com is trusted without asking" {
  # The fake key isn't on GitHub: getting as far as "Permission denied" means the host key was known.
  run ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -T git@github.com
  [[ "$output" == *"Permission denied (publickey)"* ]]
}

@test "the 1Password token is in the Keychain, whole" {
  security unlock-keychain -p admin ~/Library/Keychains/login.keychain-db # over SSH it's locked
  [ "$(security find-generic-password -s dotfiles-op -a "$USER" -w)" = "$TEST_OP_TOKEN" ]
}

@test "Claude Code's settings keep their keys and gain the status line" {
  jq -e '.keepMe == true and .statusLine.command == "sh ~/.claude/statusline.sh"' ~/.claude/settings.json
  [ -x ~/.claude/statusline.sh ]
}

@test "druk has its two themes" {
  for ext in vesper ayu; do jq -e .name ~/.config/druk/extensions/$ext/extension.json; done
}

@test "the repo has its gitleaks hooks" {
  [ -x ~/.dotfiles/.git/hooks/pre-commit ]
  [ -x ~/.dotfiles/.git/hooks/pre-push ]
}

@test "Finder's favorites are the ones post-bootstrap.sh declares, in order" {
  run ~/.dotfiles/scripts/finder-favorites.swift
  [ "$status" -eq 0 ]
  expected="$(printf '%s\n' ~/Developer ~/Pictures/Screenshots ~/Pictures ~/Downloads ~/Documents /Applications ~/Desktop)"
  [ "$output" = "$expected" ] || { echo "$output"; false; }
}

# dev-path against a fake GitHub: bare repos under $BATS_TEST_TMPDIR/github, which git fetches
# git@github.com:<owner>/<repo>.git from, and a HOME of its own, so the VM's ~/Developer stays as install.sh left it.
fake_github() {
  local spec
  git init -q "$BATS_TEST_TMPDIR/seed"
  git -C "$BATS_TEST_TMPDIR/seed" -c commit.gpgsign=false commit -q --allow-empty -m seed
  for spec in "$@"; do git clone -q --bare "$BATS_TEST_TMPDIR/seed" "$BATS_TEST_TMPDIR/github/$spec.git"; done
  export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.$BATS_TEST_TMPDIR/github/.insteadOf" GIT_CONFIG_VALUE_0="git@github.com:"
  export DEVELOPER_OWNERS="test-a test-b" DEVELOPER_HOMES="test-a/home test-b/other"
  fake_home="$BATS_TEST_TMPDIR/home"
  dev="$fake_home/Developer"
}
dev_path() { HOME="$fake_home" ~/.local/bin/dev-path "$@"; }
last_line() { printf '%s\n' "${1##*$'\n'}"; } # of $1; bats runs on macOS's bash 3.2: no ${lines[-1]}

@test "dev clones a repo into its owner's folder the first time, and only then" {
  fake_github test-a/one
  run --separate-stderr dev_path test-a/one
  [ "$status" -eq 0 ] && [ "$output" = "$dev/test-a/one" ] && [[ "$stderr" == *Cloning* ]]
  git -C "$dev/test-a/one" rev-parse HEAD
  run --separate-stderr dev_path test-a/one
  [ "$status" -eq 0 ] && [ "$output" = "$dev/test-a/one" ] && [ -z "$stderr" ]
}

@test "dev finds a bare name here, or under the one owner on GitHub that has it" {
  fake_github test-a/one test-b/one test-b/two
  run dev_path two
  [ "$status" -eq 0 ] && [ "$(last_line "$output")" = "$dev/test-b/two" ]
  run dev_path one # on GitHub under both owners
  [ "$status" -eq 1 ] && [[ "$output" == *"say which: test-a/one test-b/one"* ]]
  dev_path test-b/one
  run dev_path one # here now: no need to ask GitHub
  [ "$status" -eq 0 ] && [ "$output" = "$dev/test-b/one" ]
  run dev_path three
  [ "$status" -eq 1 ] && [[ "$output" == *"nor on GitHub under test-a test-b"* ]]
  run dev_path ../three
  [ "$status" -eq 1 ]
}

@test "dev alone goes to ~/Developer, and each home repo is at its top" {
  fake_github test-a/home test-b/other
  [ "$(dev_path)" = "$dev" ]
  [ ! -e "$dev" ] # nothing cloned
  run dev_path home
  [ "$status" -eq 0 ] && [ "$(last_line "$output")" = "$dev/home" ]
  [ "$(dev_path test-a/home)" = "$dev/home" ]
  run dev_path test-b/other
  [ "$status" -eq 0 ] && [ "$(last_line "$output")" = "$dev/other" ]
  [ "$(dev_path other)" = "$dev/other" ]
}

@test "dev refuses a home that would share a folder with an owner or another home" {
  fake_github
  DEVELOPER_HOMES="test-a/test-b" run dev_path
  [ "$status" -eq 1 ] && [[ "$output" == *"test-a/test-b would take"* ]]
  DEVELOPER_HOMES="test-a/home test-b/home" run dev_path
  [ "$status" -eq 1 ] && [[ "$output" == *"test-b/home would take"* ]]
}

@test "dev's completion lists the homes, the checkouts here and, through gh, the owners' repos" {
  fake_github test-a/one
  dev_path test-a/one
  mkdir -p "$dev/test-b" # an owner with no checkout yet, last in the list
  mkdir -p "$BATS_TEST_TMPDIR/bin"
  cat >"$BATS_TEST_TMPDIR/bin/gh" <<'EOF'
#!/bin/bash
[ "$1 $2" = "repo list" ] && echo "$3/remote"
EOF
  chmod +x "$BATS_TEST_TMPDIR/bin/gh"
  expected="$(printf '%s\n' home other test-a/one test-a/remote test-b/remote)"
  PATH="$BATS_TEST_TMPDIR/bin:$PATH" run dev_path --list
  [ "$status" -eq 0 ] && [ "$output" = "$expected" ] || { echo "$output"; false; }
  rm "$BATS_TEST_TMPDIR/bin/gh"
  run dev_path --list # from the cache now
  [ "$output" = "$expected" ]
}

@test "dev is a command of a new terminal, and goes to the repo" {
  fake_github test-a/one
  # the terminal starts in the real HOME, so it reads ~/.zshrc; dev then works in the fake one
  run terminal "export HOME='$fake_home'; dev test-a/one && pwd"
  [ "$status" -eq 0 ] && [ "$(last_line "$output")" = "$dev/test-a/one" ]
}

@test "nothing wrote into the repo" {
  run git -C ~/.dotfiles status --porcelain
  [ "$status" -eq 0 ]
  [ -z "$output" ] || { echo "$output"; git -C ~/.dotfiles diff | head -40; false; }
}
