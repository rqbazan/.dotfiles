#!/bin/bash
# mise run update: bump config/mise's pinned tools, lock them and run the checks. No install, no commit.
#   scripts/update.sh [--dry-run]      UPDATE_SUMMARY=<file>: also write the report there
set -euo pipefail

# The part of its version a tool keeps: all of it, its minor version or, never bumped unattended, its major
keep() { # name version
  case "$1" in
    pnpm) echo "$2" ;; # other repos pin it
    python | go) echo "$2" | cut -d. -f1,2 ;;
    *) echo "${2%%.*}" ;;
  esac
}

root="$(cd "$(dirname "$0")/.." && pwd)"
conf="$root/config/mise"
dry_run=false
[ "${1:-}" != --dry-run ] || dry_run=true

recipe() { MISE_CONFIG_DIR="$conf" MISE_AUTO_INSTALL=false MISE_EXEC_AUTO_INSTALL=false mise "$@"; }

# Prints the config with the tool's version replaced on its line; fails if there is no such line
set_version() { # file name old new
  awk -v name="$2" -v old="\"$3\"" -v new="\"$4\"" '
    {
      eq = index($0, "=")
      key = substr($0, 1, eq - 1)
      gsub(/[ \t"]/, "", key)
      at = index(substr($0, eq + 1), old)
      if (key == name && at && !found) {
        found = 1
        at += eq
        $0 = substr($0, 1, at - 1) new substr($0, at + length(old))
      }
      print
    }
    END { exit !found }
  ' "$1"
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# --global: config/mise's tools, not the ones this project's mise.toml shadows them with
for profile in personal work; do
  recipe -E "$profile" outdated --bump --global --json | jq -r --arg conf "$conf/" '
    .[] | select(.bump != null and (.source.path | startswith($conf)))
    | [.name, .requested, .bump, .source.path, (.release_url // "")] | @tsv'
done | sort -u >"$work/outdated"

bumped=""
beyond=""
while IFS=$'\t' read -r name old newest file url; do
  kept="$(keep "$name" "$old")"
  case "$newest" in
    "$kept" | "$kept".*) new="$newest" ;;
    *)
      new="$(recipe latest "$name@$kept")" || new="$old"
      beyond+="- \`$name\` $new → $newest"$'\n'
      url=""
      ;;
  esac
  [ "$new" != "$old" ] || continue
  if ! $dry_run; then
    set_version "$file" "$name" "$old" "$new" >"$work/config" || { echo "✗ no line for $name in $file" >&2; exit 1; }
    cat "$work/config" >"$file"
  fi
  bumped+="| \`$name\` | $old | $new | ${url:+[notes]($url)} |"$'\n'
done <"$work/outdated"

{
  if [ -n "$bumped" ]; then
    printf '| Tool | From | To | Release |\n| --- | --- | --- | --- |\n%s' "$bumped"
    printf '\nBefore this reaches main: mise run test:func\n'
  else
    echo "Nothing to bump."
  fi
  [ -z "$beyond" ] || printf '\nNewer releases, left for a bump by hand:\n\n%s' "$beyond"
} | tee "${UPDATE_SUMMARY:-/dev/null}"

if $dry_run || [ -z "$bumped" ]; then exit 0; fi

cd "$root"
mise run lock
mise run check
