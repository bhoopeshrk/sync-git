import { App } from 'obsidian';
import { normalizeFilePath } from './utils';

export interface LocalFileStat {
	path: string;
	size: number;
	mtime: number;
}

export interface IncludedScan {
	files: Map<string, LocalFileStat>;
	unreadable: { path: string; reason: string }[];
}

/**
 * Normalizes a literal vault-relative path from the include list.
 * Returns `null` for empty, absolute or escaping paths.
 */
export function normalizeIncludePath(raw: string): string | null {
	if (typeof raw !== 'string') return null;
	let value = raw.trim().replace(/\\/g, '/');
	if (!value) return null;
	if (value.startsWith('/') || /^[A-Za-z]:\//.test(value)) return null;
	value = value
		.replace(/^(\.\/)+/, '')
		.replace(/\/+/g, '/')
		.replace(/\/+$/, '');
	if (!value || value === '.') return null;

	const normalized = normalizeFilePath(value);
	if (!normalized || normalized.startsWith('/')) return null;
	if (normalized.split('/').some((part) => part === '..')) return null;
	return normalized;
}

/**
 * Matches a path against literal include entries. A folder entry matches
 * everything below it; matching stops at path boundaries.
 */
export function createIncludeMatcher(
	paths: readonly string[],
): (path: string) => boolean {
	const includes = paths
		.map((path) => normalizeIncludePath(path))
		.filter((path): path is string => path !== null)
		.map((path) => path.toLowerCase());

	return (path: string) => {
		const candidate = normalizeFilePath(path)
			.replace(/\/+$/, '')
			.toLowerCase();
		return includes.some(
			(include) =>
				candidate === include || candidate.startsWith(`${include}/`),
		);
	};
}

/**
 * True when a path is inside the config directory or has a hidden segment.
 * Used by the write path, where the vault index cannot manage such folders.
 */
export function isHiddenVaultPath(path: string, configDir: string): boolean {
	const normalized = normalizeFilePath(path);
	const dir = normalizeFilePath(configDir);
	if (normalized === dir || normalized.startsWith(`${dir}/`)) return true;
	return normalized.split('/').some((part) => part.startsWith('.'));
}

/**
 * True when a path has a hidden parent folder (or is inside the config
 * directory). Root dotfiles such as `.gitignore` stay regular files.
 */
export function isHiddenParentPath(path: string, configDir: string): boolean {
	const normalized = normalizeFilePath(path);
	const dir = normalizeFilePath(configDir);
	if (normalized === dir || normalized.startsWith(`${dir}/`)) return true;
	const parts = normalized.split('/');
	return parts
		.slice(0, -1)
		.some((part) => part.startsWith('.') && part !== '.' && part !== '..');
}

/**
 * Walks literal include entries through the adapter, because the vault index
 * does not expose hidden paths.
 */
export async function collectIncludedFiles(
	app: App,
	includePaths: readonly string[],
	isExcluded: (path: string) => boolean,
): Promise<IncludedScan> {
	const files = new Map<string, LocalFileStat>();
	const unreadable: { path: string; reason: string }[] = [];
	const visited = new Set<string>();
	const adapter = app.vault.adapter;

	const report = (path: string, error: unknown) => {
		unreadable.push({
			path,
			reason: error instanceof Error ? error.message : String(error),
		});
	};

	const addFile = async (path: string) => {
		const normalized = normalizeFilePath(path);
		if (visited.has(normalized) || isExcluded(normalized)) return;
		visited.add(normalized);
		try {
			const stat = await adapter.stat(normalized);
			if (!stat || stat.type !== 'file') return;
			files.set(normalized, {
				path: normalized,
				size: stat.size,
				mtime: stat.mtime,
			});
		} catch (error) {
			report(normalized, error);
		}
	};

	const walk = async (path: string): Promise<void> => {
		const normalized = normalizeFilePath(path);
		if (visited.has(normalized) || isExcluded(normalized)) return;
		visited.add(normalized);
		try {
			const stat = await adapter.stat(normalized);
			if (!stat) return;
			if (stat.type === 'file') {
				files.set(normalized, {
					path: normalized,
					size: stat.size,
					mtime: stat.mtime,
				});
				return;
			}
			const listing = await adapter.list(normalized);
			for (const file of listing.files) await addFile(file);
			for (const folder of listing.folders) await walk(folder);
		} catch (error) {
			report(normalized, error);
		}
	};

	for (const include of includePaths) {
		const normalized = normalizeIncludePath(include);
		if (normalized) await walk(normalized);
	}
	return { files, unreadable };
}
