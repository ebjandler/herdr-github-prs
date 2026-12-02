#!/bin/sh
# Usage: prs.sh [login]   ("" or none = the active gh account)
# Prints one GraphQL JSON reply: every open PR involving that account (review requested, mine,
# involved: assigned/mentioned/commented, reviewed), with review decision and CI rollup.
# Goes through gh.sh, so the token stays in the child's environment. Exit codes as gh.sh.
#
# The four searches go as four requests at once: GitHub runs a query's searches one after another,
# and when search is slow (~5 s each) one combined query outlives its ~10 s gateway and gets HTTP 502.
# Each request is retried once.
login=${1:-}
here=$(dirname "$0")
F='nodes { ... on PullRequest { number title url updatedAt isDraft headRefName isCrossRepository reviewDecision repository { nameWithOwner }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } }'
dir=$(mktemp -d) || exit 1
trap 'rm -rf "$dir"' EXIT

# one <key> <search terms>: writes {"<key>":{...}} to $dir/<key>, gh's stderr to .err, its exit code to .code
one() {
  q="{ $1: search(query: \"is:pr is:open $2 archived:false sort:updated-desc\", type: ISSUE, first: 100) { $F } }"
  for _ in 1 2; do
    sh "$here/gh.sh" "$login" api graphql -f query="$q" --jq '.data' >"$dir/$1" 2>"$dir/$1.err"
    code=$?
    [ "$code" -eq 0 ] || [ "$code" -ge 126 ] && break # done, or no gh / no such login: retrying won't help
  done
  echo "$code" >"$dir/$1.code"
}

one review "review-requested:@me" &
one mine "author:@me" &
one involved "involves:@me -author:@me -review-requested:@me" &
one reviewed "reviewed-by:@me -author:@me -review-requested:@me" &
wait

out=""
for k in review mine involved reviewed; do
  code=$(cat "$dir/$k.code" 2>/dev/null || echo 1)
  [ "$code" -eq 0 ] || { cat "$dir/$k.err" >&2; exit "$code"; }
  # {"review":{...}} → "review":{...}, joined into one {"data":{...}}
  part=$(sed -e '1s/^[[:space:]]*{//' -e '$s/}[[:space:]]*$//' "$dir/$k")
  out="${out:+$out,}$part"
done
printf '{"data":{%s}}\n' "$out"
