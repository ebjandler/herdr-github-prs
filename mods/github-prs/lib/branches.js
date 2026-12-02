// Impure: the GitHub Desktop-style picker's git work. Pick a repo from your git folders, pick a branch,
// and it opens as a Herdr space nested under the repo's (each branch in its own worktree).
import { exec, run, notify, spaces, panes, home, appHome } from "herdr";
import { parseBranches, parseRepos, parseWorktrees, spaceFor, worktreePath } from "./repo.js";
import { currentLogin, prefs, rootsOf } from "./actions.js";

const MOD = "github-prs";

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
export async function fetchOrigin(main) {
  const r = await git(main, ["fetch", "--prune", "origin"], 180_000);
  if (!r.ok) throw new Error(r.err || "git fetch failed");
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
// - otherwise a new worktree (a branch only on origin gets a local branch tracking it), fast-forwarded to
//   origin when it can be, in a new space. The repo's own space is opened first so the branch nests under it.
export async function openBranch(repo, b) {
  const label = `${repo.name} · ${b.name}`;
  try {
    let wts = await worktreesOf(repo.path);
    const all = () => wts.map((w) => w.path);
    if (b.current) return show(repo.path, all());
    let at = wts.find((w) => w.branch === b.name)?.path;
    if (!at) {
      at = worktreePath(home(), repo.name, b.name, prefs().worktreeDir);
      notify({ title: `Checking out ${label}`, body: at, level: "info", timeout: 5000 });
      const add = b.local
        ? ["worktree", "add", at, b.name]
        : ["worktree", "add", "--track", "-b", b.name, at, `origin/${b.name}`];
      const r = await git(repo.path, add, 600_000);
      if (!r.ok) return fail(`Can't check out ${label}`, r.err);
      // A local branch behind origin: bring it up to date, as long as that's a fast-forward.
      if (b.local && /behind/.test(b.track) && !/ahead/.test(b.track)) await git(at, ["merge", "--ff-only", "@{upstream}"], 120_000);
      wts = await worktreesOf(repo.path).catch(() => [...wts, { path: at, branch: b.name }]);
    }
    show(repo.path, all(), false);
    show(at, all());
  } catch (e) {
    fail(`Can't open ${label}`, e?.message ?? e);
  }
}
