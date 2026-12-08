import { isRecord } from "@oh-my-pi/pi-utils";

export type EditObservation = "clean" | "introducedErrors" | "unknown";

/** Classify one direct or resolved mutation. Previews, failed validations and non-file writes are excluded. */
export function observeMutation(tool: string, details: unknown): EditObservation | undefined {
	if (!isRecord(details)) return undefined;
	if (tool === "ast_edit") {
		if (details.applied !== true || typeof details.filesTouched !== "number" || details.filesTouched < 1)
			return undefined;
		return bucket([details.newErrorCount]);
	}
	if (tool === "write") {
		if (details.touchesNoFiles === true || typeof details.resolvedPath !== "string") return undefined;
		return bucket([errorCount(details)]);
	}
	if (tool !== "edit") return undefined;
	const files = (Array.isArray(details.perFileResults) ? details.perFileResults : [details]).filter(
		file =>
			isRecord(file) &&
			file.isError !== true &&
			typeof file.path === "string" &&
			(file.diff || file.diffOmitted || file.oldText !== file.newText || file.move),
	);
	return files.length ? bucket(files.map(errorCount)) : undefined;
}

function errorCount(file: Record<string, unknown>): unknown {
	return isRecord(file.diagnostics) ? file.diagnostics.newErrorCount : undefined;
}

function bucket(counts: unknown[]): EditObservation {
	if (counts.some(value => typeof value === "number" && value > 0)) return "introducedErrors";
	return counts.every(value => value === 0) ? "clean" : "unknown";
}
