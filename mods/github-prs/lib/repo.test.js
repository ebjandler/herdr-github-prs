// Run: node lib/repo.test.js
import assert from "node:assert";
import { slugFromRemote, parseWorktrees, branchFor, worktreePath, spaceFor, spaceCwd, parseRepos, parseBranches, fuzzy, ago, pullPlan } from "./repo.js";

assert.equal(slugFromRemote("git@github.com:Acme/widgets.git"), "acme/widgets");
assert.equal(slugFromRemote("https://github.com/o/r"), "o/r");
assert.equal(slugFromRemote("https://x-access-token:abc@github.com/o/r.git\n"), "o/r");
assert.equal(slugFromRemote("ssh://git@github.com/o/r.git"), "o/r");
assert.equal(slugFromRemote(""), null);

const wts = parseWorktrees(`worktree /r/main\nHEAD a\nbranch refs/heads/main\n\nworktree /r/old\nprunable gone\n\nworktree /w/feat\nHEAD b\ndetached\n\nworktree /w/x\nHEAD c\nbranch refs/heads/feat/x\n`);
assert.deepEqual(wts, [{ path: "/r/main", branch: "main" }, { path: "/w/feat", branch: null }, { path: "/w/x", branch: "feat/x" }]);

assert.equal(branchFor({ number: 7, headRef: "feat/x", cross: false }), "feat/x");
assert.equal(branchFor({ number: 7, headRef: "main", cross: true }), "pr-7");
assert.equal(worktreePath("/h", "widgets", "ISSUE-1/fix it"), "/h/.herdr/worktrees/widgets/ISSUE-1-fix-it");
assert.equal(worktreePath("/h", "widgets", "a/b", "/data/wt/"), "/data/wt/widgets/a-b");

const spaces = [{ id: "s1", tabs: [{ id: "t1" }], folder: "/r/main" }, { id: "s2", tabs: [{ id: "t2" }], folder: "/x" }, { id: "s3", machine: "mini", tabs: [], folder: "/w/x" }];
const panes = [{ tab: "t1", cwd: "/r/main" }, { tab: "t2", cwd: "/w/x/sub" }];
const all = ["/r/main", "/w/x"];
assert.equal(spaceFor("/w/x", all, spaces, panes).id, "s2");          // pane inside the worktree
assert.equal(spaceFor("/r/main", all, spaces, panes).id, "s1");
assert.equal(spaceFor("/w/feat", all, spaces, panes), undefined);     // no space open: caller makes one
assert.equal(spaceCwd(spaces[1], panes), "/w/x/sub");                 // its first terminal, not where it opened
assert.equal(spaceCwd(spaces[2], panes), "/w/x");                     // no terminal: the folder it opened in
assert.equal(spaceCwd({ tabs: [] }, panes), "");
const repos = parseRepos("/g/zeta\tmain\tgit@github.com:o/Zeta.git\n/g/alpha\t\t\n");
assert.deepEqual(repos, [{ path: "/g/alpha", name: "alpha", branch: null, slug: null }, { path: "/g/zeta", name: "zeta", branch: "main", slug: "o/zeta" }]);

const refs = [
  "refs/heads/main\t100\t[behind 2]",
  "refs/remotes/origin/main\t300\t",
  "refs/remotes/origin/HEAD\t300\t",
  "refs/heads/old\t50\t",
  "refs/remotes/origin/new-thing\t200\t",
  "refs/remotes/upstream/ignored\t999\t",
  "refs/heads/feat/x\t150\t[ahead 1]",
].join("\n");
const br = parseBranches(refs, [{ path: "/r/main", branch: "main" }, { path: "/w/x", branch: "feat/x" }], "/r/main");
assert.deepEqual(br.map((b) => b.name), ["main", "new-thing", "feat/x", "old"]);
assert.deepEqual(br[0], { name: "main", local: true, remote: true, at: 300, track: "behind 2", worktree: "/r/main", current: true });
assert.deepEqual(br[1], { name: "new-thing", local: false, remote: true, at: 200, track: "", worktree: null, current: false });
assert.equal(br[2].worktree, "/w/x");
assert.equal(br[2].track, "ahead 1");

assert.deepEqual(fuzzy(["feat/login-fix", "main", "fix/logout"], "fix log", (x) => x), ["feat/login-fix", "fix/logout"]);
assert.equal(fuzzy([1, 2], "  ", String).length, 2);
assert.equal(ago(1000, 1000 + 3 * 86400), "3d ago");
assert.equal(ago(1000, 1010), "just now");
assert.equal(pullPlan({ upstream: null, behind: 3 }), null);
assert.equal(pullPlan({ upstream: "origin/main", behind: 0, dirty: 2 }), null);
assert.equal(pullPlan({ upstream: "origin/main", behind: 3 }), "pull");
assert.match(pullPlan({ upstream: "origin/main", behind: 3, ahead: 1 }), /diverged/);
assert.match(pullPlan({ upstream: "origin/main", behind: 1, dirty: 2 }), /^2 uncommitted changes, so 1 new commit not pulled/);
console.log("ok");
