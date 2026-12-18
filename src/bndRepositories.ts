import * as path from 'path';
import * as vscode from 'vscode';
import { RepositoriesSearchView, repositoriesSearchViewId } from './repositoriesSearchView';

export const repositoriesViewId = 'bnd.repositories';
export const repositoriesListCommand = 'bnd.repositories.list';
export const repositoryEntryMime = 'application/vnd.bnd.repository-entry';
export const resolutionEntryMime = 'application/vnd.bnd.resolution-entry';

export interface ResolutionRepositoryEntry {
    workspace: string;
    repo: number;
    repoName: string;
    bsn: string;
    version?: string;
}

export function resolutionEntriesFor(nodes: readonly RepoNode[]): ResolutionRepositoryEntry[] {
    return nodes.filter((node): node is Extract<RepoNode, { type: 'bundle' | 'version' }> =>
        node.type === 'bundle' || node.type === 'version').map(node => ({
        workspace: node.ws,
        repo: node.repo.index,
        repoName: node.repo.name,
        bsn: node.type === 'bundle' ? node.bundle.bsn : node.bsn,
        version: node.type === 'version' ? node.info.version : undefined,
    }));
}

export interface RepositoriesServer {
    supports(command: string): Promise<boolean>;
    execute(command: string, args: unknown[], token?: vscode.CancellationToken): Promise<unknown>;
}

export interface RepoInfo {
    index: number;
    name: string;
    kind: 'workspace' | 'plugin';
    title?: string | null;
    tooltip?: string | null;
    location?: string | null;
    status?: string | null;
    writable: boolean;
    remote: boolean;
    refreshable: boolean;
    actionable: boolean;
    searchable: boolean;
    p2: boolean;
    tags: string[];
}

interface BundleInfo { bsn: string; title?: string | null; tooltip?: string | null; project?: string }
interface VersionInfo { version: string; title?: string | null; tooltip?: string | null }
interface FeatureInfo { id: string; version: string; label?: string | null; provider?: string | null }
interface FeatureItem {
    id: string;
    version?: string | null;
    type?: string;
    match?: string | null;
    filter?: string | null;
    optional?: boolean;
}
interface SearchResult { repo: number; repoName: string; bsn?: string | null; version?: string | null; type?: string | null }

export interface RepositoryEntry { bsn: string; version?: string; workspace?: boolean; feature?: boolean }

export type RepoNode =
    | { type: 'workspace'; ws: string; label: string; standalone?: boolean }
    | { type: 'repo'; ws: string; repo: RepoInfo; results?: SearchResult[]; listing?: Record<string, unknown>; matched?: boolean }
    | { type: 'project'; ws: string; repo: RepoInfo; name: string; bundles: BundleInfo[] }
    | { type: 'bundle'; ws: string; repo: RepoInfo; bundle: BundleInfo }
    | { type: 'version'; ws: string; repo: RepoInfo; bsn: string; info: VersionInfo; resource?: boolean }
    | { type: 'feature'; ws: string; repo: RepoInfo; feature: FeatureInfo }
    | { type: 'featureGroup'; ws: string; repo: RepoInfo; label: string; items: FeatureItem[] }
    | { type: 'featureItem'; ws: string; repo: RepoInfo; item: FeatureItem }
    | { type: 'message'; label: string; error?: boolean };

export interface AdvancedSearch { namespace: string; filter: string; label: string }

export interface AdvancedSearchInput {
    kind: 'package' | 'service' | 'other';
    name?: string;
    range?: string;
    namespace?: string;
    filter?: string;
}

const object = (value: unknown): Record<string, unknown> => {
    if (!value || typeof value !== 'object') throw new Error('Incompatible bnd Language Server response.');
    const record = value as Record<string, unknown>;
    if (typeof record.error === 'string') throw new Error(record.error);
    return record;
};

const array = <T>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];

export function entryFor(node: RepoNode): RepositoryEntry | undefined {
    if (node.type === 'version') return { bsn: node.bsn, version: node.info.version };
    if (node.type === 'bundle') return { bsn: node.bundle.bsn, workspace: node.repo.kind === 'workspace' };
    if (node.type === 'feature') return { bsn: node.feature.id, version: node.feature.version || undefined, feature: true };
    if (node.type === 'featureItem') {
        return { bsn: node.item.id, version: node.item.version ?? undefined, feature: node.item.type === 'feature' || undefined };
    }
    return undefined;
}

const identityInstruction = /^-(runrequires|runblacklist)(\..+)?$/;
export const featureType = 'org.eclipse.update.feature';

/**
 * Formats an entry for the given bnd instruction. `-runrequires` and `-runblacklist` take `osgi.identity`
 * requirements; every other instruction takes `bsn;version=...`. Without an instruction, features use the
 * requirement form because they cannot be written as `bsn;version=...`.
 */
export function formatEntry(entry: RepositoryEntry, instruction?: string): string {
    if (instruction ? identityInstruction.test(instruction) : entry.feature) {
        const terms = [`(osgi.identity=${ldapEscape(entry.bsn)})`];
        if (entry.feature) terms.push(`(type=${featureType})`);
        if (entry.version) terms.push(`(version>=${ldapEscape(entry.version)})`);
        return `osgi.identity;filter:='${terms.length > 1 ? `(&${terms.join('')})` : terms[0]}'`;
    }
    if (entry.version) return `${entry.bsn};version='${entry.version}'`;
    return `${entry.bsn};version=${entry.workspace ? 'snapshot' : 'latest'}`;
}

/** Returns the instruction (property key) whose value contains `line`, following `\` continuations upwards. */
export function instructionAt(lineAt: (line: number) => string, line: number): string | undefined {
    let start = line;
    while (start > 0 && lineAt(start - 1).trimEnd().endsWith('\\')) start--;
    return /^\s*([^\s:=#]+)\s*[:=]/.exec(lineAt(start))?.[1];
}

/**
 * Joins entries as a bnd list continuation; a blank line after a continued line gets indented.
 * Features are only valid in requirement instructions and are skipped elsewhere.
 */
export function formatDropText(entries: RepositoryEntry[], lineText: string, previousLineText: string, instruction?: string): string {
    const usable = instruction && !identityInstruction.test(instruction) ? entries.filter(entry => !entry.feature) : entries;
    const body = usable.map(entry => formatEntry(entry, instruction)).join(',\\\n\t');
    const indent = body && lineText.trim() === '' && previousLineText.trimEnd().endsWith('\\') ? '\t' : '';
    return indent + body;
}

const ldapEscape = (value: string): string => value.replace(/[\\()*]/g, c => `\\${c}`);

export function packageFilter(name: string, range?: string): string {
    const pkg = `(osgi.wiring.package=${ldapEscape(name.trim())})`;
    const versions = versionRangeFilter(range);
    return versions ? `(&${pkg}${versions})` : pkg;
}

export function versionRangeFilter(range?: string): string | undefined {
    const text = range?.trim();
    if (!text) return undefined;
    const match = /^([[(])\s*([^,\s]+)\s*,\s*([^\])\s]+)\s*([\])])$/.exec(text);
    if (!match) {
        if (!/^\d+(\.\d+){0,2}(\.[\w-]+)?$/.test(text)) throw new Error(`Invalid version range: ${text}`);
        return `(version>=${text})`;
    }
    const [, open, low, high, close] = match;
    const lower = open === '[' ? `(version>=${low})` : `(!(version<=${low}))`;
    const upper = close === ']' ? `(version<=${high})` : `(!(version>=${high}))`;
    return lower + upper;
}

export function serviceFilter(name: string): string {
    return `(objectClass=${ldapEscape(name.trim())})`;
}

/**
 * Builds the repository search for the Advanced Search form. Returns undefined while the required field is empty;
 * throws for invalid input.
 */
export function buildAdvancedSearch(input: AdvancedSearchInput): AdvancedSearch | undefined {
    if (input.kind === 'package') {
        const name = input.name?.trim();
        if (!name) return undefined;
        const range = input.range?.trim();
        return { namespace: 'osgi.wiring.package', filter: packageFilter(name, range), label: `package ${name}${range ? ` ${range}` : ''}` };
    }
    if (input.kind === 'service') {
        const name = input.name?.trim();
        if (!name) return undefined;
        return { namespace: 'osgi.service', filter: serviceFilter(name), label: `service ${name}` };
    }
    const filter = input.filter?.trim();
    if (!filter) return undefined;
    const namespace = input.namespace?.trim();
    if (!namespace) throw new Error('Namespace is required.');
    if (!/^\(.*\)$/s.test(filter)) throw new Error('Filter must be enclosed in parentheses.');
    return { namespace, filter, label: `${namespace} ${filter}` };
}

export interface ParsedAction { label: string; path: string[]; enabled: boolean; checked: boolean; description?: string }

/** Parses bndtools Actionable keys: optional "-" (disabled), "!" (checked), " :: " submenus, "{description}". */
export function parseActionLabel(label: string): ParsedAction {
    const match = /^(-)?(!)?(.*?)(?:\{([^}]*)\})?$/s.exec(label)!;
    return {
        label,
        path: match[3].split(' :: ').map(part => part.trim()).filter(part => part.length > 0),
        enabled: !match[1],
        checked: !!match[2],
        description: match[4],
    };
}

/**
 * Like bndtools, only a workspace folder root containing cnf/build.bnd is a bnd workspace;
 * nested workspaces (for example examples or test fixtures) are ignored.
 */
export async function findBndWorkspaces(
    folders: readonly vscode.Uri[] = vscode.workspace.workspaceFolders?.map(folder => folder.uri) ?? []): Promise<vscode.Uri[]> {
    const roots = new Map<string, vscode.Uri>();
    for (const folder of folders) {
        if (await bndWorkspaceExists(folder.toString())) roots.set(folder.toString(), folder);
    }
    return [...roots.values()].sort((a, b) => a.fsPath.localeCompare(b.fsPath));
}

export class WorkspaceUnavailableError extends Error {}

/** The `.jar` files named by the arguments of a menu command: a Uri or tree node, plus the whole selection. */
export function jarsFromArguments(arg: vscode.Uri | { uri?: vscode.Uri } | undefined, selection?: unknown): vscode.Uri[] {
    const picked = Array.isArray(selection) && selection.length
        ? selection.map(item => item instanceof vscode.Uri ? item : (item as { uri?: vscode.Uri })?.uri)
        : [arg instanceof vscode.Uri ? arg : arg?.uri];
    const jars = picked.filter((uri): uri is vscode.Uri =>
        !!uri && uri.scheme === 'file' && uri.fsPath.toLowerCase().endsWith('.jar'));
    return [...new Map(jars.map(uri => [uri.toString(), uri])).values()];
}

/** The writable repositories of the bnd workspace that contains the file, or of the first open workspace. */
export async function writableRepositories(provider: RepositoriesProvider, file: vscode.Uri):
    Promise<{ ws: string; repos: RepoInfo[] }> {
    const workspaces = provider.workspaces.filter(root => !isBndrunUri(root.toString()));
    if (!workspaces.length) throw new Error('Open a bnd workspace to add bundles to its repositories.');
    const workspace = workspaces.find(root => {
        const relative = path.relative(root.fsPath, file.fsPath);
        return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
    }) ?? workspaces[0];
    const listing = await provider.execute(repositoriesListCommand, { workspace: workspace.toString() });
    const repos = array<RepoInfo>(listing.repositories).filter(repo => repo.writable);
    if (!repos.length) throw new Error('The workspace has no writable repository.');
    return { ws: workspace.toString(), repos };
}

export function isBndrunUri(uri: string): boolean {
    try {
        return vscode.Uri.parse(uri).fsPath.endsWith('.bndrun');
    } catch {
        return uri.endsWith('.bndrun');
    }
}

export function parseIncludedPaths(text: string, baseDir: string): string[] {
    const lines = text.split(/\r?\n/);
    const paths: string[] = [];
    for (let i = 0; i < lines.length; i++) {
        let line = lines[i];
        if (/^\s*[#!]/.test(line)) continue;
        while (line.endsWith('\\') && i + 1 < lines.length) {
            line = line.slice(0, -1) + lines[++i].trimStart();
        }
        const match = /^\s*-include(?:\.[^\s:=]+)?\s*[:=]\s*(.*)$/.exec(line);
        if (!match) continue;
        for (const rawClause of match[1].split(',')) {
            const target = rawClause.split(';')[0].trim().replace(/^[-~]+/, '').trim();
            if (!target) continue;
            const unquoted = (target.startsWith('"') && target.endsWith('"')) || (target.startsWith("'") && target.endsWith("'"))
                ? target.slice(1, -1).trim() : target;
            if (!unquoted) continue;
            const expanded = unquoted.replace(/\$\{(?:\.|basedir)\}/g, baseDir);
            paths.push(path.resolve(baseDir, expanded));
        }
    }
    return paths;
}

export async function declaresStandalone(filePath: string, visited = new Set<string>(), overrideText?: string): Promise<boolean> {
    const resolved = path.resolve(filePath);
    if (visited.has(resolved)) return false;
    visited.add(resolved);
    let text: string;
    if (overrideText !== undefined) {
        text = overrideText;
    } else {
        try {
            const uri = vscode.Uri.file(resolved);
            const stat = await vscode.workspace.fs.stat(uri);
            if (!(stat.type & vscode.FileType.File)) return false;
            text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
        } catch {
            return false;
        }
    }
    if (/^\s*-standalone\s*[:=]/m.test(text)) return true;
    for (const included of parseIncludedPaths(text, path.dirname(resolved))) {
        if (await declaresStandalone(included, visited)) return true;
    }
    return false;
}

/**
 * Mirrors Bndtools `StandaloneBndrun.isStandalone`: a `.bndrun` file is standalone when it
 * declares a `-standalone` header (directly or via `-include`) or has no enclosing `cnf`
 * directory in any parent folder.
 */
export async function isStandaloneBndrun(uri: vscode.Uri): Promise<boolean> {
    if (uri.scheme !== 'file' || !uri.fsPath.endsWith('.bndrun')) return false;
    try {
        const stat = await vscode.workspace.fs.stat(uri);
        if (!(stat.type & vscode.FileType.File)) return false;
    } catch {
        return false;
    }
    if (await declaresStandalone(uri.fsPath)) return true;
    let dir = path.dirname(path.resolve(uri.fsPath));
    while (true) {
        try {
            const stat = await vscode.workspace.fs.stat(vscode.Uri.file(path.join(dir, 'cnf')));
            if (stat.type & vscode.FileType.Directory) return false;
        } catch {
            // No cnf directory at this level.
        }
        const parent = path.dirname(dir);
        if (parent === dir) return true;
        dir = parent;
    }
}

export async function bndWorkspaceExists(workspace: string): Promise<boolean> {
    try {
        const uri = vscode.Uri.parse(workspace);
        const target = isBndrunUri(workspace) ? uri : vscode.Uri.joinPath(uri, 'cnf', 'build.bnd');
        const stat = await vscode.workspace.fs.stat(target);
        return !!(stat.type & vscode.FileType.File);
    } catch (error) {
        if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') return false;
        throw error;
    }
}

const pinnedStateKey = 'bnd.repositories.pinned';
const standaloneStateKey = 'bnd.repositories.standalone';

export class RepositoriesProvider implements vscode.TreeDataProvider<RepoNode> {
    private readonly changed = new vscode.EventEmitter<RepoNode | undefined>();
    readonly onDidChangeTreeData = this.changed.event;
    private filterText: string | undefined;
    private searchQuery: AdvancedSearch | undefined;
    private featuresShown = true;
    private expandEpoch = 0;
    /** Circled F icon for Eclipse features; set by the extension, which knows its media folder. */
    featureIcon: { light: vscode.Uri; dark: vscode.Uri } | undefined;
    private pinnedState = true;
    private standaloneUris: vscode.Uri[] = [];
    private followedBndrun: vscode.Uri | undefined;
    private roots: vscode.Uri[] = [];
    private readonly offline = new Map<string, boolean>();

    constructor(private readonly server: RepositoriesServer,
        private readonly findWorkspaces: () => Promise<vscode.Uri[]> = findBndWorkspaces,
        private readonly onState: (state: Record<string, unknown>) => void = () => undefined,
        private readonly workspaceExists: (workspace: string) => Promise<boolean> = bndWorkspaceExists) {}

    get filter(): string | undefined { return this.filterText; }
    get search(): AdvancedSearch | undefined { return this.searchQuery; }
    get showFeatures(): boolean { return this.featuresShown; }
    get pinned(): boolean { return this.pinnedState; }
    get standaloneBndruns(): vscode.Uri[] { return [...this.standaloneUris]; }
    get workspaces(): vscode.Uri[] { return this.roots; }
    get isOffline(): boolean { return [...this.offline.values()].some(Boolean); }

    setFilter(filter: string | undefined): void {
        this.filterText = filter?.trim() || undefined;
        if (this.filterText) this.searchQuery = undefined;
        this.refresh();
    }

    setSearch(search: AdvancedSearch | undefined): void {
        this.searchQuery = search;
        if (search) this.filterText = undefined;
        this.refresh();
    }

    setShowFeatures(show: boolean): void {
        this.featuresShown = show;
        this.refresh();
    }

    /** Re-renders repositories with matches expanded; the changing item id discards the user's collapse state. */
    expandMatches(): void {
        this.expandEpoch++;
        this.refresh();
    }

    setPinned(pinned: boolean): void {
        this.pinnedState = pinned;
        if (pinned) this.followedBndrun = undefined;
        this.refresh();
    }

    showStandaloneBndrun(uri: vscode.Uri): void {
        const key = uri.toString();
        if (!this.standaloneUris.some(item => item.toString() === key)) {
            this.standaloneUris.push(uri);
        }
        this.refresh();
    }

    removeStandaloneBndrun(ws: string): void {
        this.standaloneUris = this.standaloneUris.filter(item => item.toString() !== ws);
        if (this.followedBndrun?.toString() === ws) this.followedBndrun = undefined;
        this.offline.delete(ws);
        this.refresh();
    }

    followActiveBndrun(uri: vscode.Uri | undefined): void {
        if (this.pinnedState) return;
        const next = uri?.toString();
        if (this.followedBndrun?.toString() === next) return;
        this.followedBndrun = uri;
        this.refresh();
    }

    setOffline(ws: string, offline: boolean): void {
        this.offline.set(ws, offline);
        this.publish();
    }

    refresh(node?: RepoNode): void {
        this.publish();
        this.changed.fire(node);
    }

    dispose(): void {
        this.changed.dispose();
    }

    async execute(command: string, request: Record<string, unknown>, token?: vscode.CancellationToken): Promise<Record<string, unknown>> {
        const workspace = typeof request.workspace === 'string' ? request.workspace : undefined;
        if (workspace) await this.requireWorkspace(workspace);
        try {
            const response = await this.server.execute(command, [request], token);
            if (workspace) await this.requireWorkspace(workspace);
            return object(response);
        } catch (error) {
            if (workspace) await this.requireWorkspace(workspace);
            throw error;
        }
    }

    private async requireWorkspace(workspace: string): Promise<void> {
        if (await this.workspaceExists(workspace)) return;
        this.roots = this.roots.filter(root => root.toString() !== workspace);
        this.standaloneUris = this.standaloneUris.filter(uri => uri.toString() !== workspace);
        if (this.followedBndrun?.toString() === workspace) this.followedBndrun = undefined;
        this.offline.delete(workspace);
        this.onState({ 'bnd.repositories.state': this.roots.length ? 'ready' : 'empty' });
        this.refresh();
        throw new WorkspaceUnavailableError(isBndrunUri(workspace)
            ? 'The standalone .bndrun file no longer exists.'
            : 'The bnd workspace no longer exists.');
    }

    repoRequest(node: { ws: string; repo: RepoInfo }, extra: Record<string, unknown> = {}): Record<string, unknown> {
        return { workspace: node.ws, repo: node.repo.index, repoName: node.repo.name, ...extra };
    }

    private publish(): void {
        this.onState({
            'bnd.repositories.filtered': !!this.filterText,
            'bnd.repositories.searching': !!this.searchQuery,
            'bnd.repositories.featuresHidden': !this.featuresShown,
            'bnd.repositories.offline': this.isOffline,
            'bnd.repositories.pinned': this.pinnedState,
        });
    }

    async getChildren(node?: RepoNode): Promise<RepoNode[]> {
        try {
            return await this.children(node);
        } catch (error) {
            if (error instanceof WorkspaceUnavailableError) return [];
            return [{ type: 'message', label: error instanceof Error ? error.message : String(error), error: true }];
        }
    }

    private async children(node?: RepoNode): Promise<RepoNode[]> {
        if (!node) {
            if (!vscode.workspace.isTrusted) return [];
            if (!(await this.server.supports(repositoriesListCommand))) {
                this.onState({ 'bnd.repositories.state': 'unsupported' });
                return [];
            }
            const workspaceRoots = await this.findWorkspaces();
            const existingStandalone: vscode.Uri[] = [];
            for (const uri of this.standaloneUris) {
                if (await this.workspaceExists(uri.toString())) existingStandalone.push(uri);
            }
            this.standaloneUris = existingStandalone;
            if (this.followedBndrun && !(await this.workspaceExists(this.followedBndrun.toString()))) {
                this.followedBndrun = undefined;
            }
            const activeStandalone: vscode.Uri[] = [...this.standaloneUris];
            if (!this.pinnedState && this.followedBndrun
                && !activeStandalone.some(uri => uri.toString() === this.followedBndrun!.toString())) {
                activeStandalone.push(this.followedBndrun);
            }
            this.roots = [...workspaceRoots, ...activeStandalone];
            for (const workspace of this.offline.keys()) {
                if (!this.roots.some(root => root.toString() === workspace)) this.offline.delete(workspace);
            }
            this.publish();
            this.onState({ 'bnd.repositories.state': this.roots.length ? 'ready' : 'empty' });
            return [
                ...workspaceRoots.map(root => ({ type: 'workspace' as const, ws: root.toString(), label: path.basename(root.fsPath) })),
                ...activeStandalone.map(uri => ({
                    type: 'workspace' as const,
                    ws: uri.toString(),
                    label: path.basename(uri.fsPath),
                    standalone: true,
                })),
            ];
        }
        if ('ws' in node) await this.requireWorkspace(node.ws);
        switch (node.type) {
            case 'workspace': {
                const listing = await this.execute(repositoriesListCommand, { workspace: node.ws });
                this.setOffline(node.ws, listing.offline === true);
                const repos = array<RepoInfo>(listing.repositories);
                if (!this.searchQuery) {
                    if (!this.filterText) return repos.map(repo => ({ type: 'repo', ws: node.ws, repo }));
                    // Check matches in the background so one slow repository cannot block the list.
                    const filter = this.filterText;
                    const repoNodes = repos.map((repo): Extract<RepoNode, { type: 'repo' }> => ({ type: 'repo', ws: node.ws, repo }));
                    for (const repoNode of repoNodes) {
                        void this.execute('bnd.repositories.bundles', this.repoRequest(repoNode, { filter })).then(listing => {
                            if (this.filterText !== filter) return;
                            const count = array<BundleInfo>(listing.bundles).length
                                + (this.featuresShown ? array<FeatureInfo>(listing.features).length : 0);
                            repoNode.listing = listing;
                            repoNode.matched = count > 0;
                            this.changed.fire(repoNode);
                        }, () => undefined);
                    }
                    return repoNodes;
                }
                const found = await this.execute('bnd.repositories.search',
                    { workspace: node.ws, namespace: this.searchQuery.namespace, filter: this.searchQuery.filter });
                const results = array<SearchResult>(found.results);
                const nodes: RepoNode[] = repos.flatMap(repo => {
                    const matching = results.filter(result => result.repo === repo.index);
                    return matching.length ? [{ type: 'repo' as const, ws: node.ws, repo, results: matching }] : [];
                });
                return nodes.length ? nodes : [{ type: 'message', label: 'No matches.' }];
            }
            case 'repo': {
                if (node.results) {
                    const hits = node.results.filter(result => result.bsn
                        && (this.featuresShown || result.type !== featureType));
                    if (!hits.length) return [{ type: 'message', label: 'No matches.' }];
                    return hits.map(result =>
                        result.type === 'org.eclipse.update.feature'
                            ? { type: 'feature', ws: node.ws, repo: node.repo,
                                feature: { id: result.bsn!, version: result.version ?? '0.0.0' } }
                            : { type: 'version', ws: node.ws, repo: node.repo, bsn: result.bsn!, resource: true,
                                info: { version: result.version ?? '0.0.0' } });
                }
                const listing = node.listing
                    ?? await this.execute('bnd.repositories.bundles', this.repoRequest(node, { filter: this.filterText }));
                const bundles = array<BundleInfo>(listing.bundles);
                if (node.repo.kind === 'workspace') {
                    const projects = new Map<string, BundleInfo[]>();
                    for (const bundle of bundles) {
                        const project = bundle.project ?? bundle.bsn;
                        projects.set(project, [...(projects.get(project) ?? []), bundle]);
                    }
                    return [...projects].sort(([a], [b]) => a.localeCompare(b))
                        .map(([name, items]) => ({ type: 'project', ws: node.ws, repo: node.repo, name, bundles: items }));
                }
                const result: RepoNode[] = bundles.sort((a, b) => a.bsn.localeCompare(b.bsn))
                    .map(bundle => ({ type: 'bundle', ws: node.ws, repo: node.repo, bundle }));
                for (const feature of this.featuresShown ? array<FeatureInfo>(listing.features) : []) {
                    result.push({ type: 'feature', ws: node.ws, repo: node.repo, feature });
                }
                return result.length ? result : [{ type: 'message', label: this.filterText ? 'No matches.' : 'Empty' }];
            }
            case 'project':
                return node.bundles.map(bundle => ({ type: 'bundle', ws: node.ws, repo: node.repo, bundle }));
            case 'bundle': {
                const listing = await this.execute('bnd.repositories.versions', this.repoRequest(node, { bsn: node.bundle.bsn }));
                return array<VersionInfo>(listing.versions)
                    .map(info => ({ type: 'version', ws: node.ws, repo: node.repo, bsn: node.bundle.bsn, info }));
            }
            case 'feature': {
                const detail = await this.execute('bnd.repositories.feature',
                    this.repoRequest(node, { id: node.feature.id, version: node.feature.version }));
                const groups: [string, FeatureItem[]][] = [
                    ['Included Features', array<FeatureItem>(detail.includes).map(item => ({ ...item, type: 'feature' }))],
                    ['Included Bundles', array<FeatureItem>(detail.plugins).map(item => ({ ...item, type: 'bundle' }))],
                    ['Required', array<FeatureItem>(detail.requires)],
                ];
                return groups.filter(([, items]) => items.length)
                    .map(([label, items]) => ({ type: 'featureGroup', ws: node.ws, repo: node.repo, label, items }));
            }
            case 'featureGroup':
                return node.items.map(item => ({ type: 'featureItem', ws: node.ws, repo: node.repo, item }));
            default:
                return [];
        }
    }

    getTreeItem(node: RepoNode): vscode.TreeItem {
        const expandable = vscode.TreeItemCollapsibleState.Collapsed;
        const expanded = vscode.TreeItemCollapsibleState.Expanded;
        switch (node.type) {
            case 'workspace': {
                const item = new vscode.TreeItem(node.label, expanded);
                if (this.expandEpoch) item.id = `${node.ws}|root|${this.expandEpoch}`;
                item.iconPath = new vscode.ThemeIcon(node.standalone ? 'file-code' : 'root-folder');
                if (node.standalone) item.description = 'standalone';
                item.tooltip = vscode.Uri.parse(node.ws).fsPath;
                item.contextValue = node.standalone ? 'workspaceRoot standaloneRoot' : 'workspaceRoot';
                return item;
            }
            case 'repo': {
                const repo = node.repo;
                const item = new vscode.TreeItem(repo.title || repo.name,
                    node.results || node.matched ? expanded : expandable);
                if (this.filterText || node.results) item.id = `${node.ws}|${repo.index}|${repo.name}|${this.expandEpoch}|${node.results || node.matched ? 1 : 0}`;
                item.iconPath = new vscode.ThemeIcon(repo.status ? 'warning'
                    : repo.kind === 'workspace' ? 'folder-library' : repo.remote ? 'cloud' : 'repo');
                item.description = [repo.kind === 'workspace' ? 'Workspace' : '', ...repo.tags.map(tag => `#${tag}`)]
                    .filter(Boolean).join(' ') || undefined;
                const tooltip = new vscode.MarkdownString();
                tooltip.appendText(repo.tooltip || repo.name);
                if (repo.location) tooltip.appendMarkdown('\n\n').appendText(repo.location);
                if (repo.status) tooltip.appendMarkdown('\n\n').appendText(`Status: ${repo.status}`);
                item.tooltip = tooltip;
                item.contextValue = ['repo', repo.writable && 'writable', repo.remote && 'downloadable',
                    repo.refreshable && 'refreshable', repo.actionable && 'actionable'].filter(Boolean).join(' ');
                return item;
            }
            case 'project': {
                const item = new vscode.TreeItem(node.name, this.filterText ? expanded : expandable);
                item.iconPath = new vscode.ThemeIcon('project');
                item.contextValue = 'project';
                return item;
            }
            case 'bundle': {
                const item = new vscode.TreeItem(node.bundle.title || node.bundle.bsn, expandable);
                item.iconPath = new vscode.ThemeIcon('package');
                item.tooltip = node.bundle.tooltip || node.bundle.bsn;
                item.contextValue = ['bundle', node.repo.actionable && 'actionable', node.repo.remote && 'downloadable']
                    .filter(Boolean).join(' ');
                item.command = { command: 'bnd.repositories.openJar', title: 'Open in bnd JAR Viewer', arguments: [node] };
                return item;
            }
            case 'version': {
                const item = new vscode.TreeItem(node.resource ? node.bsn : node.info.title || node.info.version,
                    vscode.TreeItemCollapsibleState.None);
                item.iconPath = new vscode.ThemeIcon(node.resource ? 'star-full' : 'tag');
                if (node.resource) item.description = node.info.version;
                item.tooltip = node.info.tooltip || `${node.bsn} ${node.info.version}`;
                item.contextValue = ['version', !node.resource && node.repo.actionable && 'actionable',
                    node.repo.remote && 'downloadable'].filter(Boolean).join(' ');
                item.command = { command: 'bnd.repositories.openJar', title: 'Open in bnd JAR Viewer', arguments: [node] };
                return item;
            }
            case 'feature': {
                const item = new vscode.TreeItem(node.feature.id, expandable);
                item.iconPath = this.featureIcon ?? new vscode.ThemeIcon('extensions');
                item.description = node.feature.version;
                item.tooltip = [node.feature.label, node.feature.provider].filter(Boolean).join(' - ') || node.feature.id;
                item.contextValue = 'feature';
                return item;
            }
            case 'featureGroup': {
                const item = new vscode.TreeItem(node.label, expandable);
                item.iconPath = new vscode.ThemeIcon('folder');
                return item;
            }
            case 'featureItem': {
                const item = new vscode.TreeItem(node.item.id, vscode.TreeItemCollapsibleState.None);
                item.iconPath = node.item.type === 'feature'
                    ? this.featureIcon ?? new vscode.ThemeIcon('extensions') : new vscode.ThemeIcon('package');
                item.description = [node.item.version, node.item.match].filter(Boolean).join(' ');
                item.tooltip = [node.item.id, node.item.version, node.item.optional ? 'Optional' : undefined,
                    node.item.filter].filter(Boolean).join('\n');
                item.contextValue = node.item.type === 'feature' ? 'featureItem' : 'featureItem bundle';
                return item;
            }
            case 'message': {
                const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
                item.iconPath = new vscode.ThemeIcon(node.error ? 'error' : 'info');
                return item;
            }
        }
    }
}

export class RepositoriesDragAndDrop implements vscode.TreeDragAndDropController<RepoNode> {
    readonly dragMimeTypes = ['text/plain', 'text/uri-list', repositoryEntryMime, resolutionEntryMime];
    readonly dropMimeTypes = ['text/uri-list'];

    constructor(private readonly provider: RepositoriesProvider, private readonly put: (node: RepoNode, files: string[]) => Promise<void>) {}

    async handleDrag(source: readonly RepoNode[], data: vscode.DataTransfer): Promise<void> {
        const entries = source.map(entryFor).filter((entry): entry is RepositoryEntry => !!entry);
        if (!entries.length) return;
        data.set('text/plain', new vscode.DataTransferItem(entries.map(entry => formatEntry(entry)).join(',\\\n\t')));
        data.set(repositoryEntryMime, new vscode.DataTransferItem(JSON.stringify(entries)));
        const versions = resolutionEntriesFor(source).filter(entry => entry.version !== undefined);
        if (versions.length) data.set(resolutionEntryMime, new vscode.DataTransferItem(JSON.stringify(versions)));
        const uris: string[] = [];
        for (const entry of versions) {
            const result = await this.provider.execute('bnd.repositories.get', { ...entry });
            if (typeof result.file === 'string') uris.push(vscode.Uri.file(result.file).toString());
        }
        if (uris.length) data.set('text/uri-list', new vscode.DataTransferItem(uris.join('\r\n')));
    }

    async handleDrop(target: RepoNode | undefined, data: vscode.DataTransfer): Promise<void> {
        if (target?.type !== 'repo' || !target.repo.writable) return;
        const list = await data.get('text/uri-list')?.asString();
        const files = (list ?? '').split(/\r?\n/).map(line => line.trim())
            .filter(line => line && !line.startsWith('#') && line.toLowerCase().endsWith('.jar'));
        if (files.length) await this.put(target, files);
        else this.provider.refresh();
    }
}

class RepositoryDropProvider implements vscode.DocumentDropEditProvider {
    static readonly kind = vscode.DocumentDropOrPasteEditKind.Text.append('bnd', 'repositoryEntry');

    async provideDocumentDropEdits(document: vscode.TextDocument, position: vscode.Position, data: vscode.DataTransfer):
        Promise<vscode.DocumentDropEdit | undefined> {
        const raw = await data.get(repositoryEntryMime)?.asString();
        if (!raw) return undefined;
        const entries = JSON.parse(raw) as RepositoryEntry[];
        const instruction = instructionAt(line => document.lineAt(line).text, position.line);
        const previous = position.line > 0 ? document.lineAt(position.line - 1).text : '';
        const lineText = document.lineAt(position.line).text;
        let text = formatDropText(entries, lineText, previous, instruction);
        if (!text) return undefined;
        const before = lineText.slice(0, position.character).trimEnd();
        if (lineText.slice(position.character).trim() === '') {
            // Dropping after `key:` or a trailing `\` must start the value on its own continuation line.
            if (before.endsWith('\\')) text = `\n\t${text}`;
            else if (/^\s*[^\s:=#]+\s*[:=]$/.test(before)) text = ` ${text}`;
        }
        return new vscode.DocumentDropEdit(text, 'Insert bnd repository entry', RepositoryDropProvider.kind);
    }
}

type ActionPick = vscode.QuickPickItem & { action?: ParsedAction; group?: string };

async function pickAction(actions: ParsedAction[], prefix: string[] = []): Promise<ParsedAction | undefined> {
    const level = actions.filter(action => prefix.every((part, i) => action.path[i] === part) && action.path.length > prefix.length);
    const items: ActionPick[] = [];
    const groups = new Set<string>();
    for (const action of level) {
        const name = action.path[prefix.length];
        if (action.path.length > prefix.length + 1) {
            if (!groups.has(name)) {
                groups.add(name);
                items.push({ label: `${name} $(chevron-right)`, group: name });
            }
        } else if (action.enabled) {
            items.push({ label: `${action.checked ? '$(check) ' : ''}${name}`, description: action.description, action });
        }
    }
    const picked = await vscode.window.showQuickPick(items, { placeHolder: prefix.length ? prefix.join(' › ') : 'Repository action' });
    if (!picked) return undefined;
    return picked.action ?? pickAction(actions, [...prefix, picked.group!]);
}

export function registerRepositoriesView(context: vscode.ExtensionContext, server: RepositoriesServer,
    output?: vscode.LogOutputChannel,
    onSelection?: (entries: ResolutionRepositoryEntry[]) => Promise<void>): RepositoriesProvider {
    const setContext = (state: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(state)) void vscode.commands.executeCommand('setContext', key, value);
    };
    const provider = new RepositoriesProvider(server, findBndWorkspaces, setContext);
    provider.featureIcon = {
        light: vscode.Uri.joinPath(context.extensionUri, 'media', 'features-light.svg'),
        dark: vscode.Uri.joinPath(context.extensionUri, 'media', 'features-dark.svg'),
    };
    const savedPinned = context.workspaceState.get<boolean>(pinnedStateKey);
    if (typeof savedPinned === 'boolean') provider.setPinned(savedPinned);
    for (const saved of context.workspaceState.get<string[]>(standaloneStateKey, [])) {
        try {
            provider.showStandaloneBndrun(vscode.Uri.parse(saved));
        } catch {
            // Ignore malformed saved URI.
        }
    }
    const persistStandaloneState = () => {
        void context.workspaceState.update(pinnedStateKey, provider.pinned);
        void context.workspaceState.update(standaloneStateKey, provider.standaloneBndruns.map(uri => uri.toString()));
    };
    const syncActiveEditor = async (editor: vscode.TextEditor | undefined) => {
        if (provider.pinned || !editor) return;
        const uri = editor.document.uri;
        if (await isStandaloneBndrun(uri)) provider.followActiveBndrun(uri);
    };
    void syncActiveEditor(vscode.window.activeTextEditor);
    const fail = (error: unknown) => {
        if (error instanceof WorkspaceUnavailableError) return;
        const message = error instanceof Error ? error.message : String(error);
        output?.error(`Repositories: ${message}`);
        void vscode.window.showErrorMessage(`bnd Repositories: ${message}`);
    };
    const put = async (node: RepoNode, files: string[]) => {
        if (node.type !== 'repo') return;
        try {
            const result = await vscode.window.withProgress({ location: { viewId: repositoriesViewId } },
                () => provider.execute('bnd.repositories.put', provider.repoRequest(node, { files })));
            void vscode.window.showInformationMessage(`Added ${array(result.added).length} bundle(s) to ${node.repo.name}.`);
        } catch (error) {
            fail(error);
        }
        provider.refresh(node);
    };
    const view = vscode.window.createTreeView(repositoriesViewId, {
        treeDataProvider: provider,
        showCollapseAll: true,
        canSelectMany: true,
        dragAndDropController: new RepositoriesDragAndDrop(provider, put),
    });
    const selected = (node?: RepoNode, nodes?: RepoNode[]): RepoNode[] =>
        nodes?.length ? nodes : node ? [node] : [...view.selection];
    const copy = async (text: string) => {
        await vscode.env.clipboard.writeText(text);
        vscode.window.setStatusBarMessage('Copied to clipboard', 2000);
    };
    const jarFor = async (node: RepoNode, token?: vscode.CancellationToken): Promise<string> => {
        if (node.type !== 'version') throw new Error('Select a bundle version.');
        const result = await provider.execute('bnd.repositories.get', provider.repoRequest(node, { bsn: node.bsn, version: node.info.version }), token);
        if (typeof result.file !== 'string') throw new Error('Incompatible bnd Language Server response.');
        return result.file;
    };
    const latestJarFor = async (node: RepoNode): Promise<string> => {
        if (node.type !== 'bundle') return jarFor(node);
        const listing = await provider.execute('bnd.repositories.versions', provider.repoRequest(node, { bsn: node.bundle.bsn }));
        const [info] = array<VersionInfo>(listing.versions);
        if (!info) throw new Error(`No versions found for ${node.bundle.bsn}.`);
        return jarFor({ type: 'version', ws: node.ws, repo: node.repo, bsn: node.bundle.bsn, info });
    };
    const run = (handler: (...args: any[]) => Promise<void> | void) => async (...args: any[]) => {
        try {
            await handler(...args);
        } catch (error) {
            fail(error);
        }
    };
    let refreshTimer: NodeJS.Timeout | undefined;
    const searchView = new RepositoriesSearchView({
        filter: text => provider.setFilter(text),
        search: input => {
            try {
                provider.setSearch(buildAdvancedSearch(input));
                searchView.showError(undefined);
            } catch (error) {
                searchView.showError(error instanceof Error ? error.message : String(error));
            }
        },
    });
    const watcher = vscode.workspace.createFileSystemWatcher('**/cnf/**/*.{bnd,mvn}');
    const bndrunWatcher = vscode.workspace.createFileSystemWatcher('**/*.bndrun');
    const deletionWatcher = vscode.workspace.createFileSystemWatcher('**/*', true, true, false);
    const scheduleRefresh = () => {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => provider.refresh(), 500);
    };
    const refreshIfTrackedBndrun = (uri: vscode.Uri) => {
        if (provider.workspaces.some(root => root.toString() === uri.toString() || isBndrunUri(root.toString()))) {
            scheduleRefresh();
        }
    };
    const resolveBndrunTarget = (arg?: unknown): vscode.Uri | undefined => {
        if (arg instanceof vscode.Uri) return arg;
        if (arg && typeof arg === 'object' && 'uri' in arg && (arg as { uri?: unknown }).uri instanceof vscode.Uri) {
            return (arg as { uri: vscode.Uri }).uri;
        }
        return vscode.window.activeTextEditor?.document.uri;
    };

    context.subscriptions.push(provider, view, watcher, bndrunWatcher, deletionWatcher, { dispose: () => clearTimeout(refreshTimer) },
        vscode.window.registerWebviewViewProvider(repositoriesSearchViewId, searchView,
            { webviewOptions: { retainContextWhenHidden: true } }),
        view.onDidChangeSelection(event => {
            const entries = resolutionEntriesFor(event.selection);
            if (entries.length && onSelection) void onSelection(entries).catch(fail);
        }),
        watcher.onDidCreate(scheduleRefresh), watcher.onDidChange(scheduleRefresh), watcher.onDidDelete(scheduleRefresh),
        bndrunWatcher.onDidChange(refreshIfTrackedBndrun), bndrunWatcher.onDidDelete(refreshIfTrackedBndrun),
        deletionWatcher.onDidDelete(scheduleRefresh),
        vscode.window.onDidChangeActiveTextEditor(editor => { void syncActiveEditor(editor); }),
        vscode.workspace.onDidChangeWorkspaceFolders(() => provider.refresh()),
        vscode.workspace.onDidGrantWorkspaceTrust(() => provider.refresh()),
        vscode.languages.registerDocumentDropEditProvider({ language: 'bnd' }, new RepositoryDropProvider(), {
            providedDropEditKinds: [RepositoryDropProvider.kind], dropMimeTypes: [repositoryEntryMime],
        }),
        vscode.commands.registerCommand('bnd.repositories.showForBndrun', run(async (arg?: unknown) => {
            const target = resolveBndrunTarget(arg);
            if (!target || target.scheme !== 'file' || !target.fsPath.endsWith('.bndrun')) {
                void vscode.window.showWarningMessage('Select or open a .bndrun file to show its standalone repositories.');
                return;
            }
            provider.showStandaloneBndrun(target);
            persistStandaloneState();
            await vscode.commands.executeCommand(`${repositoriesViewId}.focus`);
        })),
        vscode.commands.registerCommand('bnd.repositories.closeStandalone', run((node?: RepoNode) => {
            const target = node ?? view.selection[0];
            if (target?.type !== 'workspace' || !target.standalone) return;
            provider.removeStandaloneBndrun(target.ws);
            persistStandaloneState();
        })),
        vscode.commands.registerCommand('bnd.repositories.pin', () => {
            provider.setPinned(true);
            persistStandaloneState();
        }),
        vscode.commands.registerCommand('bnd.repositories.unpin', () => {
            provider.setPinned(false);
            persistStandaloneState();
            void syncActiveEditor(vscode.window.activeTextEditor);
        }),
        vscode.commands.registerCommand('bnd.repositories.refresh', run(async (node?: RepoNode) => {
            await vscode.window.withProgress({ location: { viewId: repositoriesViewId } }, async () => {
                if (node?.type === 'repo') {
                    await provider.execute('bnd.repositories.reload', provider.repoRequest(node));
                } else {
                    const roots = node?.type === 'workspace' ? [node.ws] : provider.workspaces.map(root => root.toString());
                    for (const ws of roots) await provider.execute('bnd.repositories.reload', { workspace: ws });
                }
            });
            provider.refresh(node?.type === 'repo' ? node : undefined);
        })),
        vscode.commands.registerCommand('bnd.repositories.showFilter', async () => {
            await vscode.commands.executeCommand(`${repositoriesSearchViewId}.focus`);
            searchView.expandAdvanced();
        }),
        vscode.commands.registerCommand('bnd.repositories.expandMatches', () => provider.expandMatches()),
        vscode.commands.registerCommand('bnd.repositories.showFeatures', () => provider.setShowFeatures(true)),
        vscode.commands.registerCommand('bnd.repositories.hideFeatures', () => provider.setShowFeatures(false)),
        vscode.commands.registerCommand('bnd.repositories.goOffline', run(() => setOffline(true))),
        vscode.commands.registerCommand('bnd.repositories.goOnline', run(() => setOffline(false))),
        vscode.commands.registerCommand('bnd.repositories.download', run(async (node?: RepoNode, nodes?: RepoNode[]) => {
            const targets = selected(node, nodes).filter(item => item.type === 'repo' || item.type === 'bundle' || item.type === 'version');
            await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Downloading repository content', cancellable: true },
                async (progress, token) => {
                    let downloaded = 0;
                    const errors: string[] = [];
                    for (const target of targets) {
                        if (token.isCancellationRequested) break;
                        if (!('repo' in target)) continue;
                        const extra = target.type === 'bundle' ? { bsn: target.bundle.bsn }
                            : target.type === 'version' ? { bsn: target.bsn, version: target.info.version } : {};
                        progress.report({ message: target.type === 'repo' ? target.repo.name : extra.bsn });
                        const result = await provider.execute('bnd.repositories.fetch', provider.repoRequest(target, extra), token);
                        downloaded += typeof result.downloaded === 'number' ? result.downloaded : 0;
                        errors.push(...array<string>(result.errors));
                    }
                    errors.forEach(error => output?.warn(`Download: ${error}`));
                    const message = `Downloaded ${downloaded} artifact(s)${errors.length ? `, ${errors.length} failed (see output)` : ''}.`;
                    void (errors.length ? vscode.window.showWarningMessage(message) : vscode.window.showInformationMessage(message));
                });
        })),
        vscode.commands.registerCommand('bnd.repositories.addFiles', run(async (node?: RepoNode) => {
            const target = node ?? view.selection[0];
            if (target?.type !== 'repo' || !target.repo.writable) throw new Error('Select a writable repository.');
            const files = await vscode.window.showOpenDialog({
                canSelectMany: true, filters: { 'Bundles': ['jar'] }, openLabel: `Add to ${target.repo.name}`,
            });
            if (files?.length) await put(target, files.map(file => file.toString()));
        })),
        vscode.commands.registerCommand('bnd.repositories.addJars', run(async (arg?: vscode.Uri | { uri?: vscode.Uri }, selection?: unknown) => {
            const jars = jarsFromArguments(arg, selection);
            if (!jars.length) throw new Error('Select one or more .jar files to add to a repository.');
            const { ws, repos } = await writableRepositories(provider, jars[0]);
            const choice = repos.length === 1 ? { repo: repos[0] } : await vscode.window.showQuickPick(
                repos.map(repo => ({ label: repo.name, description: repo.location ?? undefined, repo })),
                { title: `Add ${jars.length === 1 ? path.basename(jars[0].fsPath) : `${jars.length} bundles`} to a repository` });
            if (choice) await put({ type: 'repo', ws, repo: choice.repo }, jars.map(jar => jar.toString()));
        })),
        vscode.commands.registerCommand('bnd.repositories.copyBsn', run(async (node?: RepoNode, nodes?: RepoNode[]) => {
            const entries = selected(node, nodes).map(entryFor).filter((entry): entry is RepositoryEntry => !!entry);
            await copy(entries.map(entry => entry.bsn).join('\n'));
        })),
        vscode.commands.registerCommand('bnd.repositories.copyVersion', run(async (node?: RepoNode, nodes?: RepoNode[]) => {
            const entries = selected(node, nodes).map(entryFor).filter((entry): entry is RepositoryEntry => !!entry?.version);
            await copy(entries.map(entry => entry.version).join('\n'));
        })),
        vscode.commands.registerCommand('bnd.repositories.copyEntry', run(async (node?: RepoNode, nodes?: RepoNode[]) => {
            const entries = selected(node, nodes).map(entryFor).filter((entry): entry is RepositoryEntry => !!entry);
            await copy(entries.map(entry => formatEntry(entry)).join(',\\\n\t'));
        })),
        vscode.commands.registerCommand('bnd.repositories.revealFile', run(async (node?: RepoNode) => {
            const file = await vscode.window.withProgress({ location: { viewId: repositoriesViewId } }, () => jarFor(node ?? view.selection[0]));
            await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(file));
        })),
        vscode.commands.registerCommand('bnd.repositories.openJar', run(async (node?: RepoNode) => {
            const file = await vscode.window.withProgress({ location: { viewId: repositoriesViewId } }, () => latestJarFor(node ?? view.selection[0]));
            await vscode.commands.executeCommand('bnd.jar.open', vscode.Uri.file(file));
        })),
        vscode.commands.registerCommand('bnd.repositories.addToResolution', run(async (node?: RepoNode) => {
            const file = await vscode.window.withProgress({ location: { viewId: repositoriesViewId } }, () => jarFor(node ?? view.selection[0]));
            await vscode.commands.executeCommand('bnd.resolution.add', vscode.Uri.file(file));
        })),
        vscode.commands.registerCommand('bnd.repositories.showManifest', run(async (node?: RepoNode) => {
            const file = await vscode.window.withProgress({ location: { viewId: repositoriesViewId } }, () => jarFor(node ?? view.selection[0]));
            if (!(await server.supports('bnd.jar.print'))) throw new Error('The bnd Language Server cannot print manifests.');
            const result = object(await server.execute('bnd.jar.print', [file]));
            const manifest = (result.manifest ?? {}) as Record<string, string>;
            const content = [`# ${file}`, ...Object.keys(manifest).sort().map(key => `${key}: ${manifest[key]}`)].join('\n');
            await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ content, language: 'bnd' }), { preview: true });
        })),
        vscode.commands.registerCommand('bnd.repositories.actions', run(async (node?: RepoNode) => {
            const target = node ?? view.selection[0];
            if (!target || !('repo' in target)) return;
            const extra = target.type === 'bundle' ? { bsn: target.bundle.bsn }
                : target.type === 'version' ? { bsn: target.bsn, version: target.info.version } : {};
            const listing = await provider.execute('bnd.repositories.listActions', provider.repoRequest(target, extra));
            const actions = array<string>(listing.actions).map(parseActionLabel);
            if (!actions.length) {
                void vscode.window.showInformationMessage('No repository actions available.');
                return;
            }
            const action = await pickAction(actions);
            if (!action) return;
            await vscode.window.withProgress({ location: { viewId: repositoriesViewId } },
                () => provider.execute('bnd.repositories.runAction', provider.repoRequest(target, { ...extra, label: action.label })));
            provider.refresh();
        })),
    );

    async function setOffline(offline: boolean): Promise<void> {
        for (const root of provider.workspaces) {
            const result = await provider.execute('bnd.workspace.offline', { workspace: root.toString(), offline });
            provider.setOffline(root.toString(), result.offline === true);
        }
        provider.refresh();
    }

    return provider;
}
