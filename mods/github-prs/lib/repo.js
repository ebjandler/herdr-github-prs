// Pure: git remotes, worktree lists and where a PR's checkout lives.

// "git@github.com:Owner/Repo.git", "https://tok@github.com/Owner/Repo" … → "owner/repo".
export const slugFromRemote = (url) => {
  const m = /[:/]([^/:]+\/[^/:]+?)(?:\.git)?\/?$/.exec((url ?? "").trim());
  return m ? m[1].toLowerCase() : null;
};

// `git worktree list --porcelain` → [{ path, branch|null }], bare and prunable ones left out.
export function parseWorktrees(text) {
  const out = [];
  for (const block of (text ?? "").split(/\n\n+/)) {
    const lines = block.split("\n");
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path || lines.some((l) => l === "bare" || l.startsWith("prunable"))) continue;
    const branch = lines.find((l) => l.startsWith("branch "))?.slice(7).replace(/^refs\/heads\//, "") ?? null;
    out.push({ path, branch });
  }
  return out;
}

// A fork's branch name could clash with one of ours (its `main`), so forks get pr-<n>.
export const branchFor = (pr) => (pr.cross ? `pr-${pr.number}` : pr.headRef);

// <dir>/<repo>/<branch, slashes as dashes>; dir defaults to Herdr's own (mods/worktree): <home>/.herdr/worktrees.
const slug = (branch) => branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
export const worktreePath = (home, repo, branch, dir = "") => `${dir.replace(/\/+$/, "") || `${home}/.herdr/worktrees`}/${repo}/${slug(branch)}`;

const inside = (p, dir) => p === dir || p.startsWith(dir + "/");

// The open space showing a checkout: its first terminal sits in it (the deepest checkout wins,
// so the main checkout's space doesn't claim a worktree nested below it).
export function spaceFor(path, allPaths, spaceList, paneList) {
  return spaceList.find((s) => {
    if (s.machine) return false;
    const at = spaceCwd(s, paneList);
    return at && inside(at, path) && !allPaths.some((p) => p !== path && p.length > path.length && inside(at, p));
  });
}

// Where a space is: its first terminal's folder now, else the folder it was opened in ("" when neither).
export function spaceCwd(space, paneList) {
  const tabs = new Set((space.tabs ?? []).map((c) => c.id));
  return (paneList.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || space.folder || "").replace(/\\/g, "/");
}

// ---------- repo & branch picker ----------

// helpers/repos.sh output → [{ path, name, branch, slug }], by name (case-insensitive).
export function parseRepos(text) {
  return (text ?? "").split("\n").filter(Boolean).map((line) => {
    const [path, branch = "", origin = ""] = line.split("\t");
    return { path, name: path.split("/").pop(), branch: branch || null, slug: slugFromRemote(origin) };
  }).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.path.localeCompare(b.path));
}

// `git for-each-ref --format='%(refname)%09%(committerdate:unix)%09%(upstream:track)' refs/heads refs/remotes/origin`
// plus the checkout list → [{ name, local, remote, at, track, current, worktree }]:
// one entry per branch name, local and origin's merged; the main checkout's branch first, then most recent commit.
export function parseBranches(text, worktrees = [], mainPath = null) {
  const by = new Map();
  for (const line of (text ?? "").split("\n").filter(Boolean)) {
    const [ref, ts = "0", track = ""] = line.split("\t");
    let name, local;
    if (ref.startsWith("refs/heads/")) { name = ref.slice(11); local = true; }
    else if (ref.startsWith("refs/remotes/origin/")) { name = ref.slice(20); local = false; }
    else continue;
    if (!local && name === "HEAD") continue;
    const b = by.get(name) ?? { name, local: false, remote: false, at: 0, track: "" };
    if (local) { b.local = true; b.track = track.replace(/^\[|\]$/g, ""); } else b.remote = true;
    b.at = Math.max(b.at, Number(ts) || 0);
    by.set(name, b);
  }
  const wt = new Map(worktrees.filter((w) => w.branch).map((w) => [w.branch, w.path]));
  return [...by.values()]
    .map((b) => ({ ...b, worktree: wt.get(b.name) ?? null, current: !!mainPath && wt.get(b.name) === mainPath }))
    .sort((a, b) => Number(b.current) - Number(a.current) || b.at - a.at || a.name.localeCompare(b.name));
}

// Filter by every space-separated word, case-insensitive.
export const fuzzy = (list, text, key) => {
  const words = (text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? list.filter((x) => { const s = key(x).toLowerCase(); return words.every((w) => s.includes(w)); }) : list;
};

// Unix seconds → "3d ago".
export const ago = (ts, now = Date.now() / 1000) => {
  const s = Math.max(0, now - ts);
  for (const [n, u] of [[31536000, "y"], [2592000, "mo"], [604800, "w"], [86400, "d"], [3600, "h"], [60, "m"]]) if (s >= n) return `${Math.floor(s / n)}${u} ago`;
  return ts ? "just now" : "";
};

// Whether to fast-forward a checkout to its upstream: "pull", null (nothing to do), or why not (shown to the person).
export function pullPlan({ upstream, ahead = 0, behind = 0, dirty = 0 }) {
  if (!upstream || !behind) return null;
  if (ahead) return `${ahead} local commit${ahead === 1 ? "" : "s"} not on ${upstream} (diverged), so not pulled`;
  if (dirty) return `${dirty} uncommitted change${dirty === 1 ? "" : "s"}, so ${behind} new commit${behind === 1 ? "" : "s"} not pulled`;
  return "pull";
}
