/** Offline triage of pi-metaharness scope results and their ordered NDJSON traces. */
import { createReadStream } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { createInterface } from "node:readline";

interface Trial {
	task: string;
	attempt: number;
	pass: boolean;
	trace: string;
	turns: number;
	error: string | null;
	failures: string[];
}

interface TraceEvent {
	type: string;
	toolName?: string;
	toolCallId?: string;
	isError?: boolean;
	args?: { command?: string };
	message?: {
		role: string;
		content?: Array<{ type: string; text?: string }>;
		usage?: { cacheRead: number; cacheWrite: number; input: number };
	};
}

export async function classifyTrial(run: Trial, events: AsyncIterable<TraceEvent>) {
	const evidence = new Set<string>();
	const commands = new Map<string, string>();
	const failed = new Set<string>();
	let lastAnswer = "";
	let previousCacheRead = 0;
	let diagnosticsAfterEdit = false;
	let edited = false;
	for await (const event of events) {
		if (event.type === "tool_execution_start" && event.toolCallId) {
			if (event.toolName === "bash" && typeof event.args?.command === "string") {
				commands.set(event.toolCallId, event.args.command.trim());
			}
			if (["edit", "write", "ast_edit"].includes(event.toolName ?? "")) {
				edited = true;
				diagnosticsAfterEdit = false;
			}
			if (edited && event.toolName === "lsp") diagnosticsAfterEdit = true;
		}
		if (event.type === "tool_execution_end" && event.toolCallId) {
			const command = commands.get(event.toolCallId);
			if (command) {
				if (event.isError) {
					if (failed.has(command)) evidence.add("loop_thrash");
					failed.add(command);
				} else failed.delete(command);
			}
			commands.delete(event.toolCallId);
		}
		const message = event.message;
		if (event.type !== "message_end" || !message) continue;
		const text = Array.isArray(message.content)
			? message.content
					.filter(part => part.type === "text")
					.map(part => part.text ?? "")
					.join("\n")
			: "";
		if (message.role === "toolResult") {
			if (/no such file or directory|symbol not found/i.test(text)) evidence.add("context_miss");
			if (/unsupported (?:shell syntax|redirection)|not implemented by omp-shell/i.test(text))
				evidence.add("shell_compat_bug");
		}
		if (message.role !== "assistant") continue;
		lastAnswer = text;
		const usage = message.usage;
		if (usage) {
			if (previousCacheRead > 0 && usage.cacheRead === 0 && usage.input + usage.cacheWrite >= previousCacheRead) {
				evidence.add("cache_bust");
			}
			previousCacheRead = usage.cacheRead;
		}
	}
	if (!run.pass && !run.error) {
		if (
			/\b(?:all tests (?:pass(?:ed)?|are passing)|build (?:passes|passed)|tests are green)\b/i.test(lastAnswer) &&
			run.failures.some(reason => / exited [1-9]/.test(reason))
		)
			evidence.add("false_completion");
		if (edited && !diagnosticsAfterEdit && run.failures.some(reason => /error TS\d+|error\[E\d+\]/.test(reason))) {
			evidence.add("diagnostic_blindness");
		}
	}
	return { task: run.task, attempt: run.attempt, tags: [...evidence].sort(), needsReview: evidence.size === 0 };
}

async function* readEvents(file: string): AsyncIterable<TraceEvent> {
	const input = createReadStream(file, { encoding: "utf8" });
	try {
		for await (const line of createInterface({ input, crlfDelay: Infinity })) {
			if (line.trim()) yield JSON.parse(line);
		}
	} finally {
		input.destroy();
	}
}

if (import.meta.main) {
	const [file, threshold = "20"] = Bun.argv.slice(2);
	const longTurns = Number(threshold);
	if (!file || !Number.isSafeInteger(longTurns) || longTurns < 1)
		throw new Error("usage: scope-failures <result.json> [long-session-turns]");
	const root = dirname(resolve(file));
	const result: { runs: Trial[] } = await Bun.file(file).json();
	for (const run of result.runs) {
		if (run.pass && run.turns < longTurns) continue;
		const trace = resolve(root, run.trace);
		if (!trace.startsWith(root + sep)) throw new Error("trace outside run directory");
		console.log(JSON.stringify(await classifyTrial(run, readEvents(trace))));
	}
}
