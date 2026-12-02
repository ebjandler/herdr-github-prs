#!/bin/sh
# Usage: repos.sh <folder>...
# Prints every main checkout found up to three levels below each folder, one per line:
#   <path> TAB <current branch, empty when detached> TAB <origin url, empty when none>
# Worktrees (.git is a file) and bare repos are skipped; their main checkout is what's listed.
for root in "$@"; do
  [ -d "$root" ] || continue
  find "$root" -maxdepth 3 -name .git -type d -prune 2>/dev/null
done | sort -u | while IFS= read -r g; do
  d=${g%/.git}
  b=$(git -C "$d" symbolic-ref --quiet --short HEAD 2>/dev/null)
  o=$(git -C "$d" remote get-url origin 2>/dev/null)
  printf '%s\t%s\t%s\n' "$d" "$b" "$o"
done
