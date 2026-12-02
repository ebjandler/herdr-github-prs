# Changelog

## Unreleased

- **Repo & branch picker** (GitHub Desktop style): the branch icon on the chip, **Open repository branch…** in the
  palette, or `github-prs.branches` in `keys.json`. Pick a repo from your git folders, then a branch (local and
  origin's, with ahead/behind); it opens as a space nested under the repo, in its own worktree when it isn't the
  repo folder's branch. Opening fetches origin but never pulls.
- **↓N on the chip** when the shown space is behind its upstream: click it to fetch and fast-forward, unless
  that would lose uncommitted changes or local-only commits.
- The card offers **Update to vX** when a newer GitHub release exists (checked at start and every 6 hours).
  One click downloads it, checks it loads, and replaces the mod's files. Releases must bump `VERSION` in `main.js`.

## v0.1.0 - 2026-11-11

First public version.

- Top-bar chip with review / mine / to fix / other / to clean counts, and a hover card listing the PRs
  (600 px wide, the title on one line and the repo, number and status pills below; the tooltip has the full title).
- Click a PR to open it in a browser, a terminal or an agent, in a git worktree made for its branch;
  an agent already running in that checkout is focused instead of duplicated.
- Choose the GitHub account (token only in the helper's own process), per-account git folders,
  org/repo include and exclude filters, sorting (attention, recent, by repo) and the refresh interval.
- Account avatars, cached once under `~/.config/herdr-app/data/github-prs/avatars/`.
- Worktrees of merged or closed PRs are offered for cleanup.

Tested on macOS with Herdr 0.1.14. Fork PRs are untested.
