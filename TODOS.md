# TODOS — Dragg

Deferred work captured during plan review. Each item has enough context to pick up cold.

---

## TODO-1: Binary detection for non-zsh shells

**What:** Improve agent CLI binary auto-detection to support fish, nushell, bash, and mise/nix/devenv users.

**Why:** Current plan uses `zsh -l -c 'which claude'` which fails silently for non-zsh users. For a tool whose entire value is running agent CLIs, first-run detection failure is trust-breaking.

**Pros:** Every user gets auto-detection, not just zsh users. Reduces first-run friction significantly.

**Cons:** Minor complexity — need to try multiple shells in sequence.

**Context:** Fix is ~15 lines in Week 3 agent config UI. Try in order: `zsh -l -c 'which <binary>'`, then `bash -l -c 'which <binary>'`, then `fish -c 'which <binary>'`, then raw `which <binary>` (catches mise/nix shims on PATH). Store detected path, show in input field for confirmation. Manual fallback always available.

**Depends on:** Week 3 agent config UI.

---

## TODO-2: File viewer (git diff) full spec before Week 3

**What:** Spec the git stash + diff workflow completely before implementing the Week 3 file viewer.

**Why:** `git_stash_ref TEXT` is in the schema but the design has no spec for: who creates the stash (answer: Rust `start_run` command), when (before spawn), what cwd to use (answer: task.cwd — not project.cwd), what happens if stash fails (clean worktree = empty string, not an error), and how stash refs are cleaned up (answer: delete stash when run is deleted via retention policy).

**Pros:** Week 3 starts with a complete spec, no rediscovery session needed.

**Cons:** None — this is just writing down decisions before implementing.

**Context:** Decisions to lock before Week 3:
- Stash created by Rust `start_run` command via `tauri-plugin-shell` running `git stash create` in task.cwd
- `git stash create` returns the stash SHA or empty string (clean worktree — store NULL, not empty string)
- Store SHA in `runs.git_stash_ref`
- Post-run diff: `git diff {stash_ref}` in task.cwd
- Cleanup: when a run is deleted (retention purge), run `git stash drop {stash_ref}` if stash_ref is not NULL
- Edge case: if stash creation fails (not a git repo, git not on PATH), set git_stash_ref = NULL, file viewer shows "Git not available for this task"

**Depends on:** Nothing blocking. Write the spec before Week 3 starts.

---

## TODO-3: Spike success criteria for Day 0 — correct stress test

**What:** Update the Day 0 spike to test sustained throughput (30-100 lines/sec for 10 minutes), not peak throughput (1000 events/sec burst).

**Why:** Outside voice flagged this: the 1000 events/sec burst test passes but tells you nothing about the real failure mode (memory creep and UI jank under sustained moderate load). A 3-minute agent run at 60 lines/sec = ~10,800 chunks. Test that without UI jank.

**Pros:** Spike validates the actual production scenario, not a synthetic stress test.

**Cons:** Slightly longer spike (run a real 3-minute agent command).

**Context:** Replace spike step 6 ("emit 1000 fake events/sec") with: run `claude` on a real task for 3+ minutes, measure: (a) UI responsiveness during streaming, (b) memory usage over time via Activity Monitor, (c) SQLite file size after run completes. Accept criteria: no visible jank, memory stable, SQLite < 5MB for a 3-minute run.

**Depends on:** Nothing. Address before Day 0 spike.

---

## TODO-4: Competitive positioning — "agent decision audit" vs. "agent observatory"

**What:** Decide whether to reframe Dragg's value prop from "watch the stream" to "review agent decisions and approve diffs" in the README and project description.

**Why:** CEO subagent review (2026-05-31) flagged that visibility into agent runs is a solved problem in 2026 (Cursor, Claude Code, Warp all have terminal panes). The real gap is post-run accountability: what did the agent change, why, and was it approved? Dragg's architecture (run_chunks, git diff viewer, file approval pane) already supports this framing.

**Context:** This is a marketing/positioning decision, not an architecture decision. The plan is correct as-is. The README first paragraph is where this lands: "Watch agents think in real time" vs. "Review what your agent changed and why." The second framing leads with diff approval (Week 3 file viewer) not stream watching.

**Depends on:** Week 3 file viewer shipping.

---

## TODO-5: Tauri auto-updater

**What:** Add `tauri-updater` plugin so users get prompted to upgrade when a new GitHub Release ships.

**Why:** Without auto-updater, users who installed v1.0 will stay on v1.0 until they manually re-download. For a developer tool with fast iteration, this creates a fragmented user base.

**Context:** `tauri-plugin-updater` is the standard path. Requires a JSON update endpoint (can be a GitHub Actions artifact). ~30 minutes to wire up. Defer post-launch — don't block v1 ship on this.

**Depends on:** First GitHub Release shipped.
