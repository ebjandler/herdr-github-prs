// Impure: the GitHub Desktop-style picker's git work. Pick a repo from your git folders, pick a branch,
// and it opens as a Herdr space nested under the repo's (each branch in its own worktree).
import { exec, run, notify, spaces, panes, home, appHome } from "herdr";
import { parseBranches, parseRepos, parseWorktrees, pullPlan, spaceCwd, spaceFor, worktreePath } from "./repo.js";
import { currentLogin, prefs, rootsOf } from "./actions.js";

const MOD = "github-prs";
export const KEY_BRANCH_REQ = `${MOD}.branch-request`; // the picker asks the bar (which lives on) to open a branch

const git = async (cwd, args, timeout) => {
  const r = await exec("git", args, { cwd, timeout });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr || r.stdout || "").trim() };
};
const fail = (title, body) => notify({ title, body: String(body).slice(0, 400), level: "error", timeout: 20000 });

// Where to look for repos: the git folders set in ⚙ for this account, else ~/Documents/GitHub.
export const repoRoots = () => { const r = rootsOf(currentLogin()); return r.length ? r : [`${home()}/Documents/GitHub`]; };

export async function listRepos() {
  const r = await exec("sh", [`${appHome()}/mods/${MOD}/helpers/repos.sh`, ...repoRoots()], { timeout: 60000 });
  if (r.code !== 0) throw new Error((r.stderr || "listing repos failed").trim());
  return parseRepos(r.stdout);
}

async function worktreesOf(main) {
  const list = await git(main, ["worktree", "list", "--porcelain"]);
  if (!list.ok) throw new Error(list.err || "git worktree list failed");
  return parseWorktrees(list.out);
}

export async function listBranches(main) {
  const [refs, wts] = await Promise.all([
    git(main, ["for-each-ref", "--format=%(refname)%09%(committerdate:unix)%09%(upstream:track)", "refs/heads", "refs/remotes/origin"]),
    worktreesOf(main),
  ]);
  if (!refs.ok) throw new Error(refs.err || "git for-each-ref failed");
  return parseBranches(refs.out, wts, main);
}

// Like Desktop's "Fetch origin": updates the remote branches (and ahead/behind) without touching any checkout.
// False when the repo has no origin remote (nothing to fetch).
export async function fetchOrigin(main) {
  if (!(await git(main, ["remote", "get-url", "origin"])).ok) return false;
  const r = await git(main, ["fetch", "--prune", "origin"], 180_000);
  if (!r.ok) throw new Error(r.err || "git fetch failed");
  return true;
}

// Fetch, retrying once: the picker's own background fetch may still hold origin's ref locks.
// True: fetched; false: no origin; null: the fetch failed.
async function fetchFresh(main) {
  try { return await fetchOrigin(main); }
  catch { await new Promise((r) => exec("sleep", ["2"]).then(r, r)); return fetchOrigin(main).catch(() => null); }
}

// Fast-forward a checkout to its upstream when that loses nothing (clean, no local-only commits); else say why not.
async function pullLatest(path, label) {
  const up = await git(path, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]);
  if (!up.ok) return notify({ title: `${label}: not updated`, body: "The branch has no upstream to pull from.", level: "warning", timeout: 8000 });
  const counts = await git(path, ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]);
  const [ahead, behind] = counts.out.split(/\s+/).map(Number);
  const status = await git(path, ["status", "--porcelain", "--untracked-files=no"]);
  const plan = pullPlan({ upstream: up.out, ahead, behind, dirty: status.out ? status.out.split("\n").length : 0 });
  if (!plan) return notify({ title: `${label}: already up to date`, level: "success", timeout: 4000 });
  if (plan !== "pull") return notify({ title: `${label}: not updated`, body: plan, level: "warning", timeout: 10000 });
  const r = await git(path, ["merge", "--ff-only", "@{upstream}"], 120_000);
  if (!r.ok) return fail(`${label}: pull failed`, r.err);
  notify({ title: `${label}: pulled ${behind} new commit${behind === 1 ? "" : "s"}`, level: "success", timeout: 5000 });
}

// The space showing a checkout, or a new one there. Unnamed, so Herdr names it after the folder and nests worktrees.
function show(path, all, focus = true) {
  const s = spaceFor(path, all, spaces(), panes());
  if (s) { if (focus) run("space.select", { id: s.id }); return; }
  run("space.new", { folder: path, ...(focus ? {} : { focus: false }) });
}

// Open `b` (from listBranches) of `repo` (from listRepos):
// - the branch the repo folder is on → the repo's own space
// - a branch with a worktree → that worktree's space
// - otherwise a new worktree (a branch only on origin gets a local branch tracking it) in a new space.
// Then it fetches origin, so the chip's ↓N shows what there is to pull; it never pulls on its own
// (an agent may be working in that checkout).
// The repo's own space is opened first so the branch nests under it.
export async function openBranch(repo, b) {
  const label = `${repo.name} · ${b.name}`;
  try {
    let wts = await worktreesOf(repo.path);
    const all = () => wts.map((w) => w.path);
    let at = b.current ? repo.path : wts.find((w) => w.branch === b.name)?.path;
    if (!at) {
      at = worktreePath(home(), repo.name, b.name, prefs().worktreeDir);
      notify({ title: `Checking out ${label}`, body: at, level: "info", timeout: 5000 });
      const add = b.local
        ? ["worktree", "add", at, b.name]
        : ["worktree", "add", "--track", "-b", b.name, at, `origin/${b.name}`];
      const r = await git(repo.path, add, 600_000);
      if (!r.ok) return fail(`Can't check out ${label}`, r.err);
      wts = await worktreesOf(repo.path).catch(() => [...wts, { path: at, branch: b.name }]);
    }
    // The space first, so the click feels instant; then what's new on origin.
    if (at !== repo.path) show(repo.path, all(), false);
    show(at, all());
    if ((await fetchFresh(repo.path)) === null) notify({ title: `${label}: couldn't fetch origin`, body: "Opened as it is locally.", level: "warning", timeout: 8000 });
  } catch (e) {
    fail(`Can't open ${label}`, e?.message ?? e);
  }
}

// ---------- pull the shown space ----------

// The shown space's checkout and how far it is from its upstream, from local refs (no fetch):
// { path, label, ahead, behind }, or null when the space isn't a git checkout on this machine.
export async function shownCheckout() {
  const s = spaces().find((x) => x.active);
  const cwd = s && !s.machine ? spaceCwd(s, panes()) : "";
  if (!cwd) return null;
  try {
    const [top, common, branch, counts] = await Promise.all([
      git(cwd, ["rev-parse", "--show-toplevel"]),
      git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
      git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]),
      git(cwd, ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]),
    ]);
    if (!top.ok) return null;
    const repo = common.ok ? common.out.replace(/\/\.git$/, "").split("/").pop() : top.out.split("/").pop();
    const [ahead = 0, behind = 0] = counts.ok ? counts.out.split(/\s+/).map(Number) : [];
    return { path: top.out, label: `${repo} · ${branch.ok ? branch.out : "detached"}`, ahead, behind };
  } catch {
    return null;
  }
}

// The chip's ↓N: fetch origin (if there is one), then fast-forward the checkout when that's safe;
// a notification says how it went.
export async function pullCheckout(c) {
  if ((await fetchFresh(c.path)) === null) return notify({ title: `${c.label}: couldn't fetch origin`, level: "warning", timeout: 8000 });
  await pullLatest(c.path, c.label);
}
