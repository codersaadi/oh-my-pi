/** Offline comparison for paired scope artifacts. It neither starts agents nor loads credentials. */
import { summarize, type ScopeResult, type ScopeSummary } from "./result";

const metrics = [
	{ key: "verifiedTasksPerDollarMinute", name: "Verified tasks per dollar-minute", direction: 1, countsAsGain: true },
	{ key: "turnsToGreen", name: "Turns to green", direction: -1, countsAsGain: true },
	{ key: "promptCacheHitRatio", name: "Prompt cache hit ratio", direction: 1, countsAsGain: true },
	{ key: "firstEditCleanRate", name: "First-edit clean rate", direction: 1, countsAsGain: true },
	{ key: "costPerVerifiedTask", name: "Cost per verified task", direction: -1, countsAsGain: true },
	{ key: "passRate", name: "Pass rate", direction: 1, countsAsGain: true },
	{ key: "editDiagnosticCoverage", name: "Edit diagnostic coverage", direction: 1, countsAsGain: false },
] as const satisfies ReadonlyArray<{
	key: keyof ScopeSummary;
	name: string;
	direction: number;
	countsAsGain: boolean;
}>;

function validateArm(arm: ScopeResult, side: string): string[] {
	const errors: string[] = [];
	const { tasks, runs, taskFingerprint } = arm.config;
	if (!taskFingerprint || !/^[a-f0-9]{64}$/.test(taskFingerprint)) errors.push(`${side}: missing fixture fingerprint`);
	const taskSet = new Set(tasks);
	if (!tasks.length || taskSet.size !== tasks.length || !Number.isSafeInteger(runs) || runs < 1) {
		return [...errors, `${side}: invalid task or attempt configuration`];
	}
	if (!arm.finishedAt || arm.total !== tasks.length * runs || arm.runs.length !== arm.total) {
		errors.push(`${side}: incomplete attempt cohort`);
	}
	const seen = new Set<string>();
	for (const row of arm.runs) {
		const key = JSON.stringify([row.task, row.attempt]);
		if (
			!taskSet.has(row.task) ||
			!Number.isSafeInteger(row.attempt) ||
			row.attempt < 1 ||
			row.attempt > runs ||
			seen.has(key)
		) {
			errors.push(`${side}: unexpected or duplicate attempt ${key}`);
		}
		seen.add(key);
		const counts = row.editDiagnostics;
		const finiteCounters = [
			row.turns,
			row.tokens.input,
			row.tokens.cacheRead,
			row.tokens.cacheWrite,
			counts?.clean,
			counts?.introducedErrors,
			counts?.unknown,
		];
		if (
			!Number.isFinite(row.costUsd) ||
			row.costUsd < 0 ||
			typeof row.elapsedThroughOracleMs !== "number" ||
			!Number.isFinite(row.elapsedThroughOracleMs) ||
			row.elapsedThroughOracleMs <= 0 ||
			finiteCounters.some(value => value === undefined || !Number.isSafeInteger(value) || value < 0)
		) {
			errors.push(`${side}: missing or invalid measurement for ${key}`);
		}
		if (
			row.hasCommandOracle !== true ||
			typeof row.pass !== "boolean" ||
			(row.pass && (row.error || row.failures.length))
		) {
			errors.push(`${side}: invalid oracle outcome for ${key}`);
		}
	}
	return errors;
}

export function checkScopeGate(baseline: ScopeResult, candidate: ScopeResult): string[] {
	const errors = [...validateArm(baseline, "baseline"), ...validateArm(candidate, "candidate")];
	const first = baseline.config;
	const second = candidate.config;
	for (const field of [
		"model",
		"thinking",
		"taskFingerprint",
		"runs",
		"concurrency",
		"timeoutSec",
		"measureEditDiagnostics",
	] as const) {
		if (first[field] !== second[field]) errors.push(`Paired arms have different ${field}`);
	}
	if (JSON.stringify(first.tasks) !== JSON.stringify(second.tasks))
		errors.push("Paired arms have different task order");
	if (errors.length) return errors;

	// Stored summaries may be stale after an interrupted write or manual rescoring.
	const before = summarize(baseline.runs);
	const after = summarize(candidate.runs);
	let improved = false;
	for (const { key, name, direction, countsAsGain } of metrics) {
		const previous = before[key];
		const current = after[key];
		if (previous == null || current == null || !Number.isFinite(previous) || !Number.isFinite(current)) {
			errors.push(`${name}: missing comparable measurement`);
		} else if ((current - previous) * direction < 0) {
			errors.push(`${name}: regressed (${previous} → ${current})`);
		} else if (current !== previous && countsAsGain) {
			improved = true;
		}
	}
	if (!improved) errors.push("No measured improvement");
	return errors;
}

if (import.meta.main) {
	const files = Bun.argv.slice(2);
	if (files.length !== 2) throw new Error("usage: gate.ts <baseline/result.json> <candidate/result.json>");
	const [baseline, candidate] = await Promise.all(files.map(file => Bun.file(file).json()));
	const errors = checkScopeGate(baseline, candidate);
	if (errors.length) {
		for (const error of errors) console.error(error);
		process.exitCode = 1;
	} else {
		console.log("Paired scope gate passed");
	}
}
