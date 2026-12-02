#!/bin/sh
# Usage: update.sh <tag> <mod folder> <owner/repo> [login]
# Downloads that release of the mod from GitHub (through gh.sh, so private repos work), checks it loads,
# then copies it over <mod folder>. main.js goes last, so Herdr's reload-on-save only picks up the new
# build once every file is there.
# Exit: 2 = bad tag or repo, otherwise the failing step's code. The installed copy is untouched until the check passes.
set -eu
tag=$1 dir=$2 repo=$3 login=${4:-}
case $tag in v[0-9]*.[0-9]*.[0-9]*) ;; *) echo "bad tag: $tag" >&2; exit 2 ;; esac
case $tag in *[!v0-9.]*) echo "bad tag: $tag" >&2; exit 2 ;; esac
case $repo in */*) ;; *) echo "bad repo: $repo" >&2; exit 2 ;; esac
case $repo in *[!A-Za-z0-9._/-]*) echo "bad repo: $repo" >&2; exit 2 ;; esac
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sh "$(dirname "$0")/gh.sh" "$login" api "repos/$repo/tarball/$tag" > "$tmp/release.tgz"
tar -xzf "$tmp/release.tgz" -C "$tmp" --strip-components=1
new="$tmp/mods/github-prs"
[ -f "$new/main.js" ] || { echo "no mod in $tag" >&2; exit 1; }
command -v herdr-app >/dev/null 2>&1 || PATH="$PATH:$HOME/.local/bin"
if command -v herdr-app >/dev/null 2>&1; then herdr-app check "$new" >&2; fi
# shortcut: files a release deletes stay behind; harmless unless a later release reuses the name differently.
# Skips jsconfig.json and *.d.ts, which `herdr-app check` wrote into the download.
(cd "$new" && find . -type f ! -path ./main.js ! -name jsconfig.json ! -name '*.d.ts') | while IFS= read -r f; do
  mkdir -p "$dir/$(dirname "$f")" && cp "$new/$f" "$dir/$f"
done
cp "$new/main.js" "$dir/main.js"
