import { randomBytes } from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import type { FileNode } from './bndExplorer';

export const explorerFilterViewId = 'bnd.explorer.filter';
/** Matching files above this count are listed collapsed instead of expanded. */
export const filterExpandLimit = 500;
export const filterResultLimit = 10000;

export interface ExplorerFilterSpec {
    include: string;
    exclude: string;
    useExcludeSettings: boolean;
}

export interface ExplorerFilterState extends ExplorerFilterSpec {
    enabled: boolean;
}

export interface ExcludeSettings {
    files?: Record<string, unknown>;
    search?: Record<string, unknown>;
    names: readonly string[];
}

/** Splits a Search-style pattern list at top-level commas; commas inside braces stay. */
export function splitPatterns(text: string): string[] {
    const patterns: string[] = [];
    let depth = 0;
    let current = '';
    for (const char of text) {
        if (char === '{') depth++;
        else if (char === '}') depth = Math.max(0, depth - 1);
        if (char === ',' && depth === 0) {
            patterns.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    patterns.push(current);
    return patterns.map(pattern => pattern.trim()).filter(Boolean);
}

/** Expands `{a,b}` groups (also nested) into separate globs. Unbalanced braces stay literal. */
export function expandBraces(pattern: string): string[] {
    const open = pattern.indexOf('{');
    if (open < 0) return [pattern];
    const parts: string[] = [];
    let depth = 0;
    let start = open + 1;
    for (let index = open; index < pattern.length; index++) {
        const char = pattern[index];
        if (char === '{') {
            depth++;
        } else if (char === '}' && --depth === 0) {
            parts.push(pattern.slice(start, index));
            const head = pattern.slice(0, open);
            const tail = pattern.slice(index + 1);
            return parts.flatMap(part => expandBraces(head + part + tail));
        } else if (char === ',' && depth === 1) {
            parts.push(pattern.slice(start, index));
            start = index + 1;
        }
    }
    return [pattern];
}

/**
 * Converts one Search view pattern into workspace-relative globs: `./x` is anchored at the
 * workspace folder, any other pattern matches at every depth, and a matching folder includes its content.
 */
export function searchGlobs(pattern: string): string[] {
    const globs = expandBraces(pattern.trim().replace(/\\/g, '/')).flatMap(single => {
        let glob = single.trim();
        if (!glob) return [];
        const anchored = glob.startsWith('./');
        glob = (anchored ? glob.slice(2) : glob).replace(/\/+$/, '');
        if (!glob) return ['**'];
        if (!anchored && glob !== '**' && !glob.startsWith('**/')) glob = `**/${glob}`;
        return glob.endsWith('/**') || glob === '**' ? [glob] : [glob, `${glob}/**`];
    });
    return [...new Set(globs)];
}

function settingGlobs(map: Record<string, unknown> | undefined): string[] {
    return Object.entries(map ?? {}).filter(([, enabled]) => enabled === true).flatMap(([glob]) => searchGlobs(`./${glob}`));
}

const join = (globs: readonly string[]): string => globs.length === 1 ? globs[0] : `{${globs.join(',')}}`;

export function isFilterActive(spec: ExplorerFilterSpec): boolean {
    return splitPatterns(spec.include).length > 0 || splitPatterns(spec.exclude).length > 0;
}

/** Builds the `findFiles` include and exclude globs; `null` disables all default excludes. */
export function buildFilterGlobs(spec: ExplorerFilterSpec, settings: ExcludeSettings): { include: string; exclude: string | null } {
    const include = splitPatterns(spec.include).flatMap(searchGlobs);
    const exclude = [...new Set([
        ...splitPatterns(spec.exclude).flatMap(searchGlobs),
        ...settings.names.flatMap(name => [`**/${name}`, `**/${name}/**`]),
        ...spec.useExcludeSettings ? [...settingGlobs(settings.files), ...settingGlobs(settings.search)] : [],
    ])];
    return { include: include.length ? join(include) : '**/*', exclude: exclude.length ? join(exclude) : null };
}

export async function findFilterMatches(spec: ExplorerFilterSpec, limit = filterResultLimit): Promise<{ files: vscode.Uri[]; limited: boolean }> {
    const globs = buildFilterGlobs(spec, {
        files: vscode.workspace.getConfiguration('files').get<Record<string, unknown>>('exclude'),
        search: vscode.workspace.getConfiguration('search').get<Record<string, unknown>>('exclude'),
        names: vscode.workspace.getConfiguration('bnd.explorer').get<string[]>('exclude', ['.git', 'node_modules']),
    });
    const files = await vscode.workspace.findFiles(globs.include, globs.exclude, limit + 1);
    return { files: files.slice(0, limit), limited: files.length > limit };
}

export interface FilterIndex {
    readonly dirs: ReadonlySet<string>;
    readonly children: ReadonlyMap<string, readonly FileNode[]>;
    readonly fileCount: number;
    readonly limited: boolean;
}

/** Groups matching files under their ancestor folders up to the containing workspace folder. */
export function buildFilterIndex(files: readonly vscode.Uri[], folders: readonly vscode.WorkspaceFolder[], limited = false): FilterIndex {
    const dirs = new Set<string>();
    const children = new Map<string, FileNode[]>();
    let fileCount = 0;
    const add = (parent: string, child: FileNode) => {
        const list = children.get(parent);
        if (list) list.push(child);
        else children.set(parent, [child]);
    };
    for (const file of files) {
        const folder = folders.find(candidate => file.toString().startsWith(candidate.uri.toString().replace(/\/?$/, '/')));
        if (!folder) continue;
        const root = folder.uri.toString();
        fileCount++;
        let child: FileNode = { uri: file, name: path.posix.basename(file.path), directory: false };
        for (;;) {
            const parentPath = path.posix.dirname(child.uri.path);
            if (parentPath === child.uri.path) break;
            const parent = child.uri.with({ path: parentPath });
            const key = parent.toString();
            add(key, child);
            if (dirs.has(key)) break;
            dirs.add(key);
            if (key === root) break;
            child = { uri: parent, name: path.posix.basename(parentPath), directory: true };
        }
    }
    return { dirs, children, fileCount, limited };
}

export function filterStatus(index: FilterIndex | undefined, active: boolean): string {
    if (!active) return 'Type patterns to filter the tree.';
    if (!index) return '';
    if (index.limited) return `Showing the first ${index.fileCount} matching files; refine the patterns.`;
    if (!index.fileCount) return 'No files match the filter.';
    return `${index.fileCount} matching file${index.fileCount === 1 ? '' : 's'}`;
}

/** Search-style "files to include" / "files to exclude" header of the bnd Explorer (a TreeView cannot host inputs). */
export class ExplorerFilterView implements vscode.WebviewViewProvider {
    private view: vscode.WebviewView | undefined;
    private pendingFocus = false;
    private status = { text: '', error: false };

    constructor(private readonly extensionUri: vscode.Uri,
        private readonly spec: () => ExplorerFilterSpec,
        private readonly onChange: (spec: ExplorerFilterSpec) => void) {}

    focus(): void {
        if (this.view) void this.view.webview.postMessage({ type: 'focus' });
        else this.pendingFocus = true;
    }

    setStatus(text: string, error = false): void {
        this.status = { text, error };
        void this.view?.webview.postMessage({ type: 'status', ...this.status });
    }

    resolveWebviewView(view: vscode.WebviewView): void {
        this.view = view;
        const codicons = vscode.Uri.joinPath(this.extensionUri, 'node_modules', '@vscode', 'codicons', 'dist');
        view.webview.options = { enableScripts: true, localResourceRoots: [codicons] };
        view.webview.onDidReceiveMessage(message => {
            if (message?.type === 'ready') {
                void view.webview.postMessage({ type: 'state', ...this.spec() });
                void view.webview.postMessage({ type: 'status', ...this.status });
                if (this.pendingFocus) {
                    this.pendingFocus = false;
                    void view.webview.postMessage({ type: 'focus' });
                }
            } else if (message?.type === 'change' && typeof message.include === 'string'
                && typeof message.exclude === 'string' && typeof message.useExcludeSettings === 'boolean') {
                this.onChange({ include: message.include, exclude: message.exclude, useExcludeSettings: message.useExcludeSettings });
            }
        });
        view.webview.html = this.html(view.webview, codicons);
        view.onDidDispose(() => { if (this.view === view) this.view = undefined; });
    }

    private html(webview: vscode.Webview, codicons: vscode.Uri): string {
        const nonce = randomBytes(16).toString('base64');
        const css = webview.asWebviewUri(vscode.Uri.joinPath(codicons, 'codicon.css')).toString();
        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${css}">
<style>
* { box-sizing: border-box; }
body { margin: 0; padding: 0 8px 4px 20px; color: var(--vscode-foreground); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); }
label { display: block; margin: 4px 0 2px; font-size: 0.9em; }
.box { display: flex; align-items: center; height: 24px; background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 2px; }
.box:focus-within { border-color: var(--vscode-focusBorder); }
input { flex: 1; min-width: 0; height: 100%; padding: 2px 6px; color: var(--vscode-input-foreground); background: transparent; border: none; outline: none; font: inherit; }
input::placeholder { color: var(--vscode-input-placeholderForeground); }
button { background: none; border: 1px solid transparent; color: var(--vscode-inputOption-activeForeground, var(--vscode-foreground)); cursor: pointer; padding: 1px; margin-right: 2px; border-radius: 3px; width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; }
button:hover { background: var(--vscode-inputOption-hoverBackground, var(--vscode-toolbar-hoverBackground)); }
button[aria-checked="true"] { background: var(--vscode-inputOption-activeBackground); border-color: var(--vscode-inputOption-activeBorder); }
button:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
#footer { margin-top: 6px; font-size: 0.9em; color: var(--vscode-descriptionForeground); }
#footer.error { color: var(--vscode-errorForeground); }
a { color: var(--vscode-textLink-foreground); text-decoration: none; cursor: pointer; }
a:hover { text-decoration: underline; }
a[hidden] { display: none; }
</style>
</head>
<body>
<label for="include">files to include</label>
<div class="box"><input id="include" type="text" placeholder="e.g. *.bnd, ./cnf, epp*/**" aria-label="files to include" spellcheck="false"></div>
<label for="exclude">files to exclude</label>
<div class="box"><input id="exclude" type="text" placeholder="e.g. *.java, **/generated/**" aria-label="files to exclude" spellcheck="false"><button id="settings" role="checkbox" aria-checked="true" title="Use Exclude Settings (files.exclude, search.exclude)" aria-label="Use Exclude Settings"><i class="codicon codicon-exclude" aria-hidden="true"></i></button></div>
<div id="footer"><span id="status" role="status"></span> <a id="clear" href="#" hidden>Clear filter</a></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const $ = id => document.getElementById(id);
let timer;
function useSettings() { return $('settings').getAttribute('aria-checked') === 'true'; }
function updateClear() { $('clear').hidden = !$('include').value.trim() && !$('exclude').value.trim(); }
function emit() {
  clearTimeout(timer);
  updateClear();
  vscode.postMessage({ type: 'change', include: $('include').value, exclude: $('exclude').value, useExcludeSettings: useSettings() });
}
function schedule() { clearTimeout(timer); updateClear(); timer = setTimeout(emit, 300); }
for (const id of ['include', 'exclude']) {
  $(id).addEventListener('input', schedule);
  $(id).addEventListener('keydown', event => { if (event.key === 'Enter') emit(); });
}
$('settings').addEventListener('click', () => {
  $('settings').setAttribute('aria-checked', String(!useSettings()));
  emit();
});
$('clear').addEventListener('click', event => {
  event.preventDefault();
  $('include').value = '';
  $('exclude').value = '';
  emit();
  $('include').focus();
});
window.addEventListener('message', event => {
  const message = event.data;
  if (message?.type === 'state') {
    $('include').value = message.include;
    $('exclude').value = message.exclude;
    $('settings').setAttribute('aria-checked', String(message.useExcludeSettings));
    updateClear();
  } else if (message?.type === 'status') {
    $('status').textContent = message.text || '';
    $('footer').classList.toggle('error', !!message.error);
  } else if (message?.type === 'focus') {
    $('include').focus();
    $('include').select();
  }
});
vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
    }
}
