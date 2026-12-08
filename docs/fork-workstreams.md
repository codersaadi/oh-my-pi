# Verified task efficiency

This public fork freezes additions to its shipped provider, agent tool, and shell builtin registries. Removing a default or fixing an existing implementation is in scope. The product objective is externally verified tasks per dollar and minute.

| Track | Write ownership | Deliverable and handoff |
| --- | --- | --- |
| A · Evaluation | `packages/metaharness`, `packages/stats` | Own the pinned task corpus, hidden oracles, per-attempt telemetry, failure classifier and paired PR comparison. Publish scores by model role. |
| B · Verification | `crates/edit`, `packages/coding-agent` | Return applied status, newly introduced errors and bounded affected-test results through existing edit/write paths. Enforce executable worker yield predicates. A timeout is an unknown result. |
| C · Context | `packages/agent` prompt assembly and streaming, `packages/ai`, `packages/snapcompact` | Freeze the initial prefix. Append dynamic state and specialized context after it. Reduce default tools to fewer than ten, preserve code anchors in text compaction and evaluate soft rules at tool boundaries. |
| D · Code graph | `crates/xfs`, `crates/ast`, `packages/mnemopi` | Provide an internal budgeted context query for signatures, callers and test edges. Refresh code-linked memories using path, symbol, AST hash and commit. B consumes test edges through the interface. |
| E · Routing | `crates/iso`, routing and trajectory state in `packages/agent` | Detect repeated failing commands, unchanged diagnostics and stalled work. Trigger advisor/escalation on evidence. Consume B's oracle and F's execution policy when selecting one verified diff across two or three clones. |
| F · Execution | `crates/natives`, `packages/natives`, `crates/shell`, `crates/builtins` | Provide policy-bound execution inside the worktree, scrub credentials and deny network by default. Delegate complex commands to a sandboxed PTY. Require independent platform tests before enabling unattended execution. |

Cross-track changes land through the owning track. C owns prompt construction and E owns routing decisions in their shared agent package. D and E expose internal functions through existing tools during the freeze.

## Measurement contract

Use the same task revisions, hidden oracle hashes, model versions, attempt counts, timeouts and concurrency on both sides. Record every attempt, including failed, timed-out and speculative work. Compare each reference role independently. Count at most one resolution per task attempt. Sum the elapsed minutes of top-level attempts through the oracle, including failures. Parallel workers contribute all spend and share their parent's elapsed time.

| Measure | Calculation |
| --- | --- |
| Verified tasks per dollar and minute | Passing attempts / (total USD × total attempt minutes). Compare only equal-sized cohorts. |
| Turns to green | Median top-level assistant turns over attempts that pass their external command oracle. Read alongside pass rate. |
| Prompt cache hit ratio | Sum of cache-read tokens / sum of fresh input, cache writes and cache reads. Target above 85%. |
| First-edit clean rate | Edit, write and AST-edit calls confirmed to introduce zero new LSP errors / all eligible calls. Record missing or timed-out observations separately and require comparable coverage. |
| Cost per verified task | All model charges, including children and advisor, / passing attempts. |
| Pass rate | Passing attempts / scheduled attempts in a completed cohort. |

The scope benchmark writes measured fields into its result and exposes them on the metaharness dashboard. Legacy runs lack cache-write and oracle timing data. Leave unavailable ratios null. Review paired complete results before enabling any prompt or runtime changes. Reject a regression in a guard metric or a change with no demonstrated gain.

## Delivery order

1. Weeks 1–2, A. Grow the command-oracle suite to 50–100 pinned multi-file TypeScript, Rust, Python and Go tasks. Include negative controls and hidden edge cases. Tag failed or long runs from trace evidence with context_miss, diagnostic_blindness, cache_bust, loop_thrash, shell_compat_bug or false_completion. Establish smol, default and slow baselines and enable the required comparison check.
2. Weeks 3–5, B and C. Measure the effect of edit diagnostics, affected tests under five seconds, worker gates, stable prompt prefixes and code tombstones. Target 35–50% fewer turns and one third of baseline token cost.
3. Weeks 6–8, D and E. Measure graph freshness, multi-hop lookups, repeated failures and advisor spend. Compare trigger-based routing against the single-trajectory baseline.
4. Weeks 9–12, E and F. Measure hard-task resolution and all-branch spend. Exercise filesystem, process, credential and network policy on Linux, macOS and Windows. Keep unattended execution gated on that platform's results.

The initial ChatGPT-backed baseline role selections are `openai-codex/gpt-5.4-mini` (smol), `openai-codex/gpt-5.4` (default) and `openai-codex/gpt-5.5` (slow). These are experiment settings awaiting a completed run. Use subscription access only, with a $0 incremental spend ceiling. Verify that model discovery and all inference stay inside the authorized backend before starting a live arm.

## Fork CI

Ordinary pull requests and main pushes run focused checks. One Linux job selects package type checks and named runtime, shell, browser, edit verification, and metaharness test suites from the changed paths. Shared build and dependency changes widen selection. Browser changes run relay unit tests and two real-browser checks for download attribution and staged upload cleanup. A Rust or native build change builds the Linux addon from the checkout. TypeScript-only checks that need the addon use its pinned package version.

The surface freeze and offline regression tests run on every pull request. Apply the `full-ci` label when a PR needs the inherited Linux test matrix. The existing CI dispatch and release paths still run the broad workflows. Nix also runs on request or when flake, dependency, and build inputs change. The live three-model benchmark runs separately from these automatic checks.
