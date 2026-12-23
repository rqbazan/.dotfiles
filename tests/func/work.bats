#!/usr/bin/env bats
# Runs inside the VM after install.sh ran twice as the work Mac.

load ../helpers

@test "work: none of the personal Mac's files" {
  [ ! -e ~/.zshrc.local ]
  [ ! -e ~/.npmrc ]
  [ ! -e ~/.local/bin/vland-registry-token ]
  for owner in rqbazan variableland withvariablelab; do [ ! -e ~/Developer/$owner ]; done
}

@test "work: ~/Developer's owners and homes come from config.local.toml, which the repo never has" {
  # shellcheck disable=SC2016 # expands in that zsh
  [ -z "$(terminal 'echo $DEVELOPER_OWNERS$DEVELOPER_HOMES')" ]
  local file=~/.dotfiles/config/mise/config.local.toml
  printf '[env]\nDEVELOPER_OWNERS = "test-org"\nDEVELOPER_HOMES = "test-user/home"\n' >"$file"
  # shellcheck disable=SC2016
  run terminal 'echo $DEVELOPER_OWNERS $DEVELOPER_HOMES'
  rm "$file"
  [ "$output" = "test-org test-user/home" ]
}

@test "work: projects pick their node, go, terraform and opentofu versions" {
  run mise settings get idiomatic_version_file_enable_tools
  [[ "$output" == *node* && "$output" == *go* && "$output" == *terraform* && "$output" == *opentofu* ]]
}
