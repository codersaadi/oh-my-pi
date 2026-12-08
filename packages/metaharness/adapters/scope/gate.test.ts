import { expect, test } from "bun:test";
import { checkScopeGate } from "./gate";
import { type ScopeResult, type ScopeRun, summarize } from "./result";

function arm(overrides: Partial<ScopeRun> = {}): ScopeResult {
	const runs: ScopeRun[] = [
		{
			task: "fixture",
			attempt: 1,
			pass: true,
			error: null,
			failures: [],
			wallMs: 20_000,
			modelMs: 100,
			toolMs: 100,
			turns: 4,
			toolCalls: 2,
			checks: [],
			verified: true,
			postEditReads: 0,
			changed: ["src.ts"],
			outOfScope: [],
			trace: "traces/fixture.txt",
			hasCommandOracle: true,
			elapsedThroughOracleMs: 30_000,
			costUsd: 1,
			tokens: { input: 10, output: 25, reasoning: 0, cacheRead: 80, cacheWrite: 10 },
			editDiagnostics: { clean: 2, introducedErrors: 0, unknown: 0 },
			...overrides,
		},
	];
	return {
		config: {
			label: "test",
			model: "provider/version",
			thinking: null,
			appendSystemPrompt: null,
			systemPromptTemplate: null,
			tasks: ["fixture"],
			taskFingerprint: "a".repeat(64),
			runs: 1,
			concurrency: 1,
			timeoutSec: 60,
			measureEditDiagnostics: true,
		},
		total: 1,
		startedAt: "2026-12-08T09:00:00Z",
		finishedAt: "2026-12-08T09:00:30Z",
		runs,
		// The gate must calculate from attempt data even if the stored summary is wrong.
		summary: summarize([]),
	};
}

test("accepts an improvement on the same cohort and rejects a regression or a tie", () => {
	expect(checkScopeGate(arm(), arm({ elapsedThroughOracleMs: 25_000 }))).toEqual([]);
	expect(checkScopeGate(arm(), arm())).toEqual(["No measured improvement"]);
	expect(checkScopeGate(arm(), arm({ turns: 5, elapsedThroughOracleMs: 25_000 }))).toEqual([
		"Turns to green: regressed (4 → 5)",
	]);
});

test("a faster arm cannot pass by losing diagnostic coverage", () => {
	const errors = checkScopeGate(
		arm(),
		arm({
			elapsedThroughOracleMs: 25_000,
			editDiagnostics: { clean: 1, introducedErrors: 0, unknown: 1 },
		}),
	);
	expect(errors).toEqual([
		"First-edit clean rate: regressed (1 → 0.5)",
		"Edit diagnostic coverage: regressed (1 → 0.5)",
	]);
});

test("rejects changed oracles, unfinished cohorts and absent telemetry", () => {
	const changed = arm();
	changed.config.taskFingerprint = "b".repeat(64);
	expect(checkScopeGate(arm(), changed)).toContain("Paired arms have different taskFingerprint");
	const unfinished = arm();
	unfinished.finishedAt = null;
	expect(checkScopeGate(arm(), unfinished)).toContain("candidate: incomplete attempt cohort");
	expect(checkScopeGate(arm(), arm({ editDiagnostics: undefined }))[0]).toContain("missing or invalid measurement");
	expect(checkScopeGate(arm(), arm({ costUsd: 0 }))).toContain(
		"Verified tasks per dollar-minute: missing comparable measurement",
	);
});

test("rejects duplicate attempt IDs even when the number of rows matches", () => {
	const duplicate = arm();
	duplicate.config.runs = 2;
	duplicate.total = 2;
	duplicate.runs.push({ ...duplicate.runs[0] });
	expect(checkScopeGate(arm(), duplicate)[0]).toContain("unexpected or duplicate attempt");
});

test("fixture fingerprints include hidden oracle bytes and are independent of checkout path", async () => {
	const { mkdtemp, mkdir, rm, writeFile } = await import("node:fs/promises");
	const { tmpdir } = await import("node:os");
	const { join } = await import("node:path");
	const { fingerprintTasks } = await import("./tasks");
	const root = await mkdtemp(join(tmpdir(), "scope-oracle-"));
	const makeTask = async (name: string, oracle: string) => {
		const repoDir = join(root, name, "repo");
		const hiddenDir = join(root, name, "hidden");
		await mkdir(repoDir, { recursive: true });
		await mkdir(hiddenDir, { recursive: true });
		await writeFile(join(repoDir, "index.ts"), "export const value = 1;\n");
		await writeFile(join(hiddenDir, "verify.ts"), oracle);
		return {
			id: "fixture",
			prompt: "Update the value",
			trap: "",
			cwd: ".",
			scope: ["index.ts"],
			verify: { commands: [{ argv: ["bun", "verify.ts"] }] },
			repoDir,
			hiddenDir,
		};
	};
	try {
		const first = await makeTask("base", "expected v1");
		const second = await makeTask("candidate", "expected v1");
		expect(await fingerprintTasks([first])).toBe(await fingerprintTasks([second]));
		await writeFile(join(second.hiddenDir, "verify.ts"), "expected v2");
		expect(await fingerprintTasks([first])).not.toBe(await fingerprintTasks([second]));
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
