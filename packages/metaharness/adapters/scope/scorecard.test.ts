import { expect, test } from "bun:test";
import { type ScopeRun, summarize } from "./result";

const passing: ScopeRun = {
	task: "sample",
	attempt: 1,
	pass: true,
	error: null,
	failures: [],
	wallMs: 20000,
	modelMs: 100,
	toolMs: 100,
	turns: 4,
	toolCalls: 2,
	checks: [],
	verified: true,
	postEditReads: 0,
	changed: ["src.ts"],
	outOfScope: [],
	trace: "traces/sample.txt",
	hasCommandOracle: true,
	elapsedThroughOracleMs: 30000,
	costUsd: 1,
	tokens: { input: 10, output: 25, reasoning: 0, cacheRead: 80, cacheWrite: 10 },
};

test("failures consume budget and time without contributing a green turn count", () => {
	const summary = summarize([passing, { ...passing, pass: false, turns: 100, costUsd: 3 }]);
	expect(summary.turnsToGreen).toBe(4);
	expect(summary.costPerVerifiedTask).toBe(4);
	expect(summary.verifiedTasksPerDollarMinute).toBe(0.25);
	expect(summary.promptCacheHitRatio).toBe(0.8);
});

test("missing telemetry, answer-only tasks and empty denominators stay visible", () => {
	expect(summarize([]).turnsToGreen).toBeNull();
	expect(summarize([{ ...passing, turns: 1 }]).promptCacheHitRatio).toBeNull();
	expect(
		summarize([{ ...passing, tokens: { ...passing.tokens, cacheWrite: undefined } }]).promptCacheHitRatio,
	).toBeNull();
	expect(summarize([{ ...passing, hasCommandOracle: false }]).costPerVerifiedTask).toBeNull();
	expect(summarize([{ ...passing, pass: false }]).costPerVerifiedTask).toBeNull();
	expect(summarize([{ ...passing, costUsd: 0 }]).verifiedTasksPerDollarMinute).toBeNull();
});

test("an unobserved edit never contributes to the clean numerator", () => {
	const run = { ...passing, editDiagnostics: { clean: 2, introducedErrors: 1, unknown: 1 } };
	expect(summarize([run]).firstEditCleanRate).toBe(0.5);
	expect(summarize([run]).editDiagnosticCoverage).toBe(0.75);
	expect(summarize([run, passing]).firstEditCleanRate).toBeNull();
});
