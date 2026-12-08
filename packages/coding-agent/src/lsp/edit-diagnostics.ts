import { isEnoent, untilAborted } from "@oh-my-pi/pi-utils";
import type { FileDiagnosticsResult } from "../tools/details/lsp";
import { workspaceDocumentPath } from "./client";
import { getConfig, getServersForFile, type LspSourcePolicy } from "./config";
import { captureDiagnosticVersions, captureOpenFileVersions, getDiagnosticsForFile } from "./diagnostics";
import { notifyFileSaved, splitServers, syncFileContent } from "./servers";

interface Snapshot {
	servers: string;
	errors: readonly string[];
}

/** Snapshot the on-disk file. An absent file has no baseline errors when measuring a creation. */
export async function observeEditDiagnostics(
	file: string,
	cwd: string,
	policy: LspSourcePolicy,
	signal?: AbortSignal,
	allowAbsent = false,
): Promise<Snapshot | undefined> {
	const timeout = AbortSignal.timeout(3_000);
	const bound = signal ? AbortSignal.any([signal, timeout]) : timeout;
	try {
		return await untilAborted(bound, async () => {
			const servers = getServersForFile(getConfig(cwd, policy), file);
			if (!servers.length) return undefined;
			const serverNames = servers
				.map(([name]) => name)
				.sort()
				.join(", ");
			const document = await workspaceDocumentPath(cwd, file);
			let content: string;
			try {
				content = await Bun.file(file).text();
			} catch (error) {
				if (allowAbsent && isEnoent(error)) return { servers: serverNames, errors: [] };
				throw error;
			}
			const { lspServers } = splitServers(servers);
			const minVersions = await captureDiagnosticVersions(cwd, servers, 2_500, bound);
			await syncFileContent(document, content, cwd, lspServers, bound);
			const expectedDocumentVersions = await captureOpenFileVersions(document, cwd, lspServers, bound);
			if (lspServers.some(([name]) => !minVersions.has(name) || !expectedDocumentVersions.has(name))) {
				return undefined;
			}
			await notifyFileSaved(document, cwd, lspServers, bound);
			const report = await getDiagnosticsForFile(document, cwd, servers, {
				signal: bound,
				minVersions,
				expectedDocumentVersions,
				captureErrorIdentities: true,
			});
			return errorSnapshot(report);
		});
	} catch {
		return undefined;
	}
}

export function errorSnapshot(report: FileDiagnosticsResult | undefined): Snapshot | undefined {
	if (!report?.server || report.unreported?.length || !report.errorIdentities) return undefined;
	return { servers: report.server.split(", ").sort().join(", "), errors: report.errorIdentities };
}

/** Ignore changed coordinates while preserving the multiplicity of each error identity. */
export function countNewEditErrors(before: Snapshot | undefined, after: Snapshot | undefined): number | undefined {
	if (!before || !after || before.servers !== after.servers) return undefined;
	const remaining = new Map<string, number>();
	for (const error of before.errors) remaining.set(error, (remaining.get(error) ?? 0) + 1);
	let introduced = 0;
	for (const error of after.errors) {
		const count = remaining.get(error) ?? 0;
		if (count === 0) introduced++;
		else remaining.set(error, count - 1);
	}
	return introduced;
}
