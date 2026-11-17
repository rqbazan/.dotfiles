#!/usr/bin/env bats
# Runs inside the VM after install.sh ran twice as the work Mac.

load ../helpers

@test "work: none of the personal Mac's files" {
  [ ! -e ~/.zshrc.local ]
  [ ! -e ~/.npmrc ]
  [ ! -e ~/.local/bin/vland-registry-token ]
  for owner in rqbazan variableland withvariablelab; do [ ! -e ~/Developer/$owner ]; done
}

@test "work: ~/Developer has nullplatform's folder, and dev knows the home repos" {
  [ -d ~/Developer/nullplatform ]
  # shellcheck disable=SC2016 # expands in that zsh
  [ "$(terminal 'echo $DEVELOPER_HOMES')" = rqbazan/np ]
}

@test "work: projects pick their node, go, terraform and opentofu versions" {
  run mise settings get idiomatic_version_file_enable_tools
  [[ "$output" == *node* && "$output" == *go* && "$output" == *terraform* && "$output" == *opentofu* ]]
}
