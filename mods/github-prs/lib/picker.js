// The repo → branch picker, drawn when this mod is opened as a dialog with props { picker: true }.
// Step 1 lists the repos in your git folders; step 2 that repo's branches (local and origin's), fetched
// from origin in the background like GitHub Desktop. Enter opens the branch as a space (see branches.js).
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, ScrollHandle } from "gpui-base";
import { theme, props, closeOverlay, home, setShared } from "herdr";
import { ago, fuzzy } from "./repo.js";
import { KEY_BRANCH_REQ, fetchOrigin, listBranches, listRepos, repoRoots } from "./branches.js";

const tilde = (p) => (p.startsWith(home()) ? `~${p.slice(home().length)}` : p);
const LAST_REPO = "github-prs.picker.repo"; // localStorage: the last repo picked, preselected next time
const NO_ORIGIN = -1;

export class Picker {
  constructor(cx) {
    this.step = "repos";
    this.repos = null; this.branches = null; this.repo = null;
    this.error = "";
    this.fetching = new Set(); // repo paths with a fetch running
    this.fetched = new Map();  // repo path → NO_ORIGIN, or when its last fetch finished
    this.at = 0; this.text = "";
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.newInput("Filter repositories");
    this.handle.focus();
    cx.spawn(async (cx) => {
      try {
        this.repos = await listRepos();
        const last = localStorage.getItem(LAST_REPO);
        this.at = Math.max(0, this.repos.findIndex((r) => r.path === last));
        this.scroll.scroll_to_item(this.at);
      } catch (e) { this.error = String(e?.message ?? e); this.repos = []; }
      cx.notify();
      cx.timer.after(80, () => this.input.focus());
    });
  }

  // One filter field per step, so each starts empty with its own placeholder.
  newInput(placeholder) {
    this.input = InputState.new({ placeholder });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.pick(cx));
  }

  close() { closeOverlay(props().overlay); }

  shown() {
    return this.step === "repos"
      ? fuzzy(this.repos ?? [], this.text, (r) => `${r.name} ${r.slug ?? ""}`)
      : fuzzy(this.branches ?? [], this.text, (b) => b.name);
  }

  openRepo(repo, cx) {
    localStorage.setItem(LAST_REPO, repo.path);
    this.step = "branches"; this.repo = repo; this.branches = null; this.error = "";
    this.newInput(`Filter branches of ${repo.name}`);
    this.text = ""; this.at = 0;
    cx.timer.after(60, () => this.input.focus());
    this.load(cx);
    this.fetch(cx);
    cx.notify();
  }

  back(cx) {
    this.step = "repos"; this.branches = null; this.error = "";
    this.newInput("Filter repositories");
    this.text = "";
    this.at = Math.max(0, (this.repos ?? []).findIndex((r) => r.path === this.repo?.path));
    this.scroll.scroll_to_item(this.at);
    cx.timer.after(60, () => this.input.focus());
    cx.notify();
  }

  load(cx) {
    const repo = this.repo;
    cx.spawn(async (cx) => {
      try { const list = await listBranches(repo.path); if (this.repo === repo) this.branches = list; }
      catch (e) { if (this.repo === repo) { this.error = String(e?.message ?? e); this.branches ??= []; } }
      cx.notify();
    });
  }

  // Per repo: leaving one mid-fetch and opening another fetches that one too.
  fetch(cx) {
    const repo = this.repo;
    if (this.fetching.has(repo.path) || this.fetched.get(repo.path) === NO_ORIGIN) return;
    this.fetching.add(repo.path);
    cx.spawn(async (cx) => {
      try {
        const did = await fetchOrigin(repo.path);
        this.fetched.set(repo.path, did ? Date.now() : NO_ORIGIN);
        if (did && this.repo === repo) this.load(cx);
      } catch (e) { if (this.repo === repo) this.error = `Fetch failed: ${String(e?.message ?? e).split("\n").pop()}`; }
      this.fetching.delete(repo.path);
      cx.notify();
    });
  }

  pick(cx, item = this.shown()[this.at]) {
    if (!item) return;
    if (this.step === "repos") return this.openRepo(item, cx);
    // The bar does the work: closing this dialog cancels anything it still has running.
    setShared(KEY_BRANCH_REQ, { at: Date.now(), repo: this.repo, branch: item });
    this.close();
  }

  key(e, cx) {
    const n = this.shown().length;
    if (e.key === "escape") { if (this.step === "branches") this.back(cx); else this.close(); }
    else if ((e.key === "down" || e.key === "up") && n) { this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n; this.scroll.scroll_to_item(this.at); }
    else if (e.key === "backspace" && this.step === "branches" && !this.text) this.back(cx);
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  repoRow(r, i, t) {
    const on = i === this.at;
    return h_flex().id(`pk-r-${i}`).flex_none().h(40).px(10).gap(10).items_center().rounded(7).cursor_pointer()
      .when(on, (e) => e.bg(t.selected)).when(!on, (e) => e.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => this.pick(cx, r))
      .child(svg("mods/workspace-chrome/folder.svg").size(14).flex_none().text_color(t.dim))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_color(t.foreground).child(r.name))
        .child(div().truncate().text_size(11).text_color(t.dim).child(r.slug ?? tilde(r.path))))
      .child(h_flex().flex_none().gap(5).items_center().text_size(11).text_color(t.muted)
        .child(svg("mods/workspace-chrome/branch.svg").size(11).text_color(t.dim))
        .child(div().max_w(180).truncate().child(r.branch ?? "detached")));
  }

  branchRow(b, i, t) {
    const on = i === this.at;
    const tag = (text, color) => div().flex_none().px(6).h(16).flex().items_center().rounded(8).bg(t.raised).text_size(10).text_color(color).child(text);
    return h_flex().id(`pk-b-${i}`).flex_none().h(34).px(10).gap(8).items_center().rounded(7).cursor_pointer()
      .when(on, (e) => e.bg(t.selected)).when(!on, (e) => e.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => this.pick(cx, b))
      .child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(b.current ? t.accent : t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(b.name))
      .when(b.current, (e) => e.child(tag("repo folder", t.accent)))
      .when(!b.current && !!b.worktree, (e) => e.child(tag("worktree", t.muted)))
      .when(!b.local, (e) => e.child(tag("origin", t.ansi4 ?? t.muted)))
      .when(!!b.track && b.track !== "gone", (e) => e.child(tag(b.track.replace("ahead ", "↑").replace("behind ", "↓").replace(", ", " "), t.ansi3 ?? t.done)))
      .child(div().flex_none().w(56).text_size(11).text_color(t.dim).text_right().child(ago(b.at)));
  }

  render() {
    const t = theme();
    const repos = this.step === "repos";
    const list = repos ? this.repos : this.branches;
    const rows = this.shown();
    const title = repos ? "Open a repository" : this.repo.name;
    const fetching = !repos && this.fetching.has(this.repo.path);
    const fetched = repos ? 0 : (this.fetched.get(this.repo.path) ?? 0);
    const status = repos
      ? (this.repos ? `${rows.length} in ${repoRoots().map(tilde).join(", ")}` : "")
      : fetching ? "Fetching origin…" : fetched === NO_ORIGIN ? "No origin remote" : fetched ? "Fetched just now" : "";
    return v_flex().id("gp-picker").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(14).gap(10).bg(t.popover).text_size(13)
      .child(h_flex().gap(8).items_center().h(24)
        .when(!repos, (e) => e.child(div().id("pk-back").size(24).rounded(5).flex().items_center().justify_center().cursor_pointer()
          .hover((s) => s.bg(t.hover)).tooltip("Back to repositories (esc)").on_click((_e, cx) => this.back(cx))
          .child(svg("mods/github-prs/icons/back.svg").size(14).text_color(t.muted))))
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(t.foreground).child(title))
        .when(!repos && fetched !== NO_ORIGIN, (e) => e.child(div().id("pk-fetch").px(8).h(24).flex().items_center().gap(6).rounded(5).border(1).border_color(t.border)
          .text_size(11.5).text_color(t.muted).tooltip("git fetch --prune origin")
          .when(!fetching, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.fetch(cx)))
          .child(svg("mods/github-prs/icons/refresh.svg").size(12).text_color(t.muted).when(fetching, (e) => e.spin(900)))
          .child("Fetch origin"))))
      .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1).border_color(t.input).bg(t.background).text_color(t.foreground))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("pk-list").track_scroll(this.scroll).size_full().overflow_y_scroll()
          .children(rows.map((x, i) => (repos ? this.repoRow(x, i, t) : this.branchRow(x, i, t))))
          .when(list === null, (e) => e.child(div().p(10).text_color(t.dim).child("Loading…")))
          .when(list !== null && rows.length === 0, (e) => e.child(div().p(10).text_color(t.dim)
            .child(repos && !this.text ? `No git repos found in ${repoRoots().map(tilde).join(", ")}. Add your folder with ⚙ in the PR card.` : "Nothing matches."))))
        .child(Scrollbar.vertical("pk-list").absolute().inset_0()))
      .when(!!this.error, (e) => e.child(div().text_size(11.5).text_color(t.blocked).truncate().child(this.error)))
      .child(h_flex().gap(8).text_size(11).text_color(t.dim)
        .child(div().flex_1().min_w(0).truncate().child(status))
        .child(repos ? "↑↓ choose · ↵ branches · esc close" : "↑↓ choose · ↵ open as space · esc back"));
  }
}
