import * as path from 'path';
import * as vscode from 'vscode';
import { isLaunchTarget } from './bndLaunch';
import { parseIncludedPaths } from './bndRepositories';

const candidateGlob = '**/{*.bndrun,bnd.bnd}';

/** What a run file can do; each flag is published as a context key holding the paths for which it is true. */
export type RunCapability = 'resolve' | 'run' | 'test';
export type RunFlags = Record<RunCapability, boolean>;

export const capabilityContextKeys: Record<RunCapability, string> = {
    resolve: 'bnd.resolvableFiles',
    run: 'bnd.runnableFiles',
    test: 'bnd.testableFiles',
};

const capabilityKeys: Record<RunCapability, RegExp> = {
    resolve: /^-runrequires(?![\w-])/,
    run: /^-run(fw|bundles)(?![\w-])/,
    test: /^-testpath(?![\w-])/,
};

export type TextReader = (fsPath: string) => Promise<string | undefined>;

const pathKey = (fsPath: string): string => {
    const resolved = path.resolve(fsPath);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};

const continues = (line: string): boolean => /(?:^|[^\\])(?:\\\\)*\\$/.test(line);

/** Names the bnd property keys of a properties text; comment lines and continuation lines are skipped. */
function propertyKeys(text: string): string[] {
    const lines = text.split(/\r?\n/);
    const keys: string[] = [];
    for (let i = 0; i < lines.length; i++) {
        if (/^\s*[#!]/.test(lines[i])) continue;
        const key = /^\s*([^\s:=]+)/.exec(lines[i]);
        if (key) keys.push(key[1]);
        while (continues(lines[i]) && i + 1 < lines.length) i++;
    }
    return keys;
}

/** Whether a key is `-runrequires` or a variant such as `-runrequires.extra` or `-runrequires+`. */
export function declaresRunRequires(text: string): boolean {
    return propertyKeys(text).some(key => capabilityKeys.resolve.test(key));
}

/** Reads open documents from their editor so unsaved edits count, other files from disk. */
export const readBndText: TextReader = async fsPath => {
    const key = pathKey(fsPath);
    const open = vscode.workspace.textDocuments.find(document => document.uri.scheme === 'file' && pathKey(document.uri.fsPath) === key);
    if (open) return open.getText();
    try {
        return Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.file(fsPath))).toString('utf8');
    } catch {
        return undefined;
    }
};

async function enclosingWorkspace(file: string, read: TextReader): Promise<string | undefined> {
    for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
        if (await read(path.join(dir, 'cnf', 'build.bnd')) !== undefined) return dir;
        if (path.dirname(dir) === dir) return undefined;
    }
}

export interface RunFileScan {
    flags: RunFlags;
    /** Path keys of the files read, the file itself and its `-include` chain. */
    files: string[];
}

/**
 * Evaluates what a `.bndrun` or `bnd.bnd` file can do from its own text and the files it includes through
 * `-include`: it can be resolved with a `-runrequires*` key, run with `-runfw` or `-runbundles` (a `.bndrun`
 * always runs), and tested with `-testpath`. Include paths may use `${.}` and `${workspace}`; other macros and
 * URLs are not followed.
 */
export async function scanRunFile(fsPath: string, read: TextReader = readBndText): Promise<RunFileScan> {
    const flags: RunFlags = { resolve: false, run: fsPath.endsWith('.bndrun'), test: false };
    const visited = new Set<string>();
    let workspace: Promise<string | undefined> | undefined;
    const visit = async (file: string): Promise<void> => {
        const resolved = path.resolve(file);
        const key = pathKey(resolved);
        if (visited.has(key)) return;
        visited.add(key);
        let text = await read(resolved);
        if (text === undefined) return;
        const keys = propertyKeys(text);
        for (const capability of Object.keys(capabilityKeys) as RunCapability[]) {
            if (keys.some(name => capabilityKeys[capability].test(name))) flags[capability] = true;
        }
        if (text.includes('${workspace}')) {
            workspace ??= enclosingWorkspace(path.resolve(fsPath), read);
            const root = await workspace;
            if (root) text = text.replace(/\$\{workspace\}/g, () => root);
        }
        for (const included of parseIncludedPaths(text, path.dirname(resolved))) await visit(included);
    };
    await visit(fsPath);
    return { flags, files: [...visited] };
}

/**
 * Tracks which `.bndrun` and `bnd.bnd` files of the open workspace folders can be resolved, run and tested, and
 * publishes their paths in the `bnd.resolvableFiles`, `bnd.runnableFiles` and `bnd.testableFiles` context keys
 * for the editor menus.
 */
export class RunFiles implements vscode.Disposable {
    private candidates = new Map<string, string>();
    private readonly dependencies = new Map<string, Set<string>>();
    private flags = new Map<string, { file: string; flags: RunFlags }>();
    private readonly changed = new vscode.EventEmitter<void>();
    readonly onDidChange = this.changed.event;
    private queue: Promise<void> = Promise.resolve();
    private timer?: ReturnType<typeof setTimeout>;
    private pendingRefresh = false;
    private readonly pendingUpdates = new Set<string>();

    constructor(
        private readonly find: () => Thenable<vscode.Uri[]> = () => vscode.workspace.findFiles(candidateGlob),
        private readonly read: TextReader = readBndText,
        private readonly publish: (key: string, paths: Record<string, true>) => unknown =
            (key, paths) => vscode.commands.executeCommand('setContext', key, paths),
    ) {}

    can(capability: RunCapability, uri: vscode.Uri | undefined): boolean {
        return uri?.scheme === 'file' && !!this.flags.get(pathKey(uri.fsPath))?.flags[capability];
    }

    /** Whether a change to the file can change the result of a candidate. */
    affects(uri: vscode.Uri): boolean {
        if (uri.scheme !== 'file') return false;
        const key = pathKey(uri.fsPath);
        return this.candidates.has(key) || [...this.dependencies.values()].some(files => files.has(key));
    }

    /** Rescans the workspace folders for run files. */
    refresh(): Promise<void> {
        return this.enqueue(async () => {
            const files = (await this.find()).filter(uri => uri.scheme === 'file' && isLaunchTarget(uri.fsPath));
            this.candidates = new Map(files.map(uri => [pathKey(uri.fsPath), uri.fsPath]));
            this.dependencies.clear();
            await this.evaluate([...this.candidates.keys()], new Map());
        });
    }

    /** Re-evaluates the run files that are or include the changed file. */
    update(uri: vscode.Uri): Promise<void> {
        return this.enqueue(async () => {
            const key = pathKey(uri.fsPath);
            const affected = [...this.candidates.keys()].filter(candidate =>
                candidate === key || this.dependencies.get(candidate)?.has(key));
            if (affected.length) await this.evaluate(affected, new Map(this.flags));
        });
    }

    scheduleRefresh(): void {
        this.pendingRefresh = true;
        this.schedule();
    }

    scheduleUpdate(uri: vscode.Uri): void {
        if (!this.affects(uri)) return;
        this.pendingUpdates.add(uri.toString());
        this.schedule();
    }

    dispose(): void {
        clearTimeout(this.timer);
        this.changed.dispose();
    }

    private schedule(): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            const updates = [...this.pendingUpdates].map(uri => vscode.Uri.parse(uri));
            this.pendingUpdates.clear();
            if (this.pendingRefresh) {
                this.pendingRefresh = false;
                void this.refresh();
            } else {
                for (const uri of updates) void this.update(uri);
            }
        }, 300);
    }

    private enqueue(work: () => Promise<void>): Promise<void> {
        this.queue = this.queue.then(work, work).catch(() => undefined);
        return this.queue;
    }

    private pathsFor(capability: RunCapability, flags: Map<string, { file: string; flags: RunFlags }>): Record<string, true> {
        const paths: Record<string, true> = {};
        for (const { file, flags: value } of flags.values()) if (value[capability]) paths[file] = true;
        return paths;
    }

    private async evaluate(keys: string[], next: Map<string, { file: string; flags: RunFlags }>): Promise<void> {
        const texts = new Map<string, Promise<string | undefined>>();
        const read: TextReader = file => {
            const key = pathKey(file);
            if (!texts.has(key)) texts.set(key, this.read(file));
            return texts.get(key)!;
        };
        await Promise.all(keys.map(async key => {
            const file = this.candidates.get(key)!;
            const scan = await scanRunFile(file, read);
            this.dependencies.set(key, new Set(scan.files));
            next.set(key, { file, flags: scan.flags });
        }));
        for (const key of [...next.keys()]) if (!this.candidates.has(key)) next.delete(key);
        let modified = false;
        for (const capability of Object.keys(capabilityContextKeys) as RunCapability[]) {
            const before = Object.keys(this.pathsFor(capability, this.flags)).sort().join('\n');
            const after = Object.keys(this.pathsFor(capability, next)).sort().join('\n');
            if (before === after) continue;
            modified = true;
            await this.publish(capabilityContextKeys[capability], this.pathsFor(capability, next));
        }
        this.flags = next;
        if (modified) this.changed.fire();
    }
}

export function registerRunFiles(context: vscode.ExtensionContext): RunFiles {
    const tracker = new RunFiles();
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.{bnd,bndrun}');
    context.subscriptions.push(
        tracker, watcher,
        watcher.onDidCreate(() => tracker.scheduleRefresh()),
        watcher.onDidDelete(() => tracker.scheduleRefresh()),
        watcher.onDidChange(uri => tracker.scheduleUpdate(uri)),
        vscode.workspace.onDidSaveTextDocument(document => tracker.scheduleUpdate(document.uri)),
        vscode.workspace.onDidChangeTextDocument(event => tracker.scheduleUpdate(event.document.uri)),
        vscode.workspace.onDidCloseTextDocument(document => tracker.scheduleUpdate(document.uri)),
        vscode.workspace.onDidChangeWorkspaceFolders(() => tracker.scheduleRefresh()),
    );
    void tracker.refresh();
    return tracker;
}
