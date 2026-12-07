import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import type { AdvancedSearchInput } from './bndRepositories';

export const repositoriesSearchViewId = 'bnd.repositories.search';

export interface RepositoriesSearchHandlers {
    filter(text: string): void;
    search(input: AdvancedSearchInput): void;
}

/** Search header of the Repositories view: a filter box that expands into a typed Advanced Search form. */
export class RepositoriesSearchView implements vscode.WebviewViewProvider {
    private view: vscode.WebviewView | undefined;

    private pendingAdvanced = false;

    constructor(private readonly handlers: RepositoriesSearchHandlers) {}

    /** Opens the Advanced Search form; works before the webview is resolved. */
    expandAdvanced(): void {
        if (this.view) void this.view.webview.postMessage({ type: 'expandAdvanced' });
        else this.pendingAdvanced = true;
    }

    showError(message: string | undefined): void {
        void this.view?.webview.postMessage({ type: 'error', message });
    }

    resolveWebviewView(view: vscode.WebviewView): void {
        this.view = view;
        view.webview.options = { enableScripts: true };
        view.webview.html = this.html(view.webview);
        view.webview.onDidReceiveMessage(message => {
            if (message?.type === 'filter' && typeof message.text === 'string') {
                this.handlers.filter(message.text);
            } else if (message?.type === 'search' && message.input && typeof message.input === 'object') {
                this.handlers.search(message.input as AdvancedSearchInput);
            }
        });
        view.onDidDispose(() => { if (this.view === view) this.view = undefined; });
        if (this.pendingAdvanced) {
            this.pendingAdvanced = false;
            this.expandAdvanced();
        }
    }

    private html(webview: vscode.Webview): string {
        const nonce = randomBytes(16).toString('base64');
        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
* { box-sizing: border-box; }
body { margin: 0; padding: 2px 8px 2px 2px; color: var(--vscode-foreground); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); }
.row { display: flex; align-items: center; gap: 2px; margin-bottom: 2px; }
.fields { margin-left: 22px; }
.fields[hidden], .row[hidden] { display: none; }
button { background: none; border: none; color: var(--vscode-foreground); cursor: pointer; padding: 2px; border-radius: 3px; width: 20px; height: 22px; flex: none; }
button:hover { background: var(--vscode-toolbar-hoverBackground); }
button:focus-visible, input:focus-visible, select:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
input, select { width: 100%; min-width: 0; height: 24px; padding: 2px 6px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 2px; font: inherit; }
select { background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); border-color: var(--vscode-dropdown-border, transparent); }
label { display: block; margin: 4px 0 2px; font-size: 0.9em; }
#error { color: var(--vscode-errorForeground); margin: 2px 0 0 22px; font-size: 0.9em; }
#error:empty { display: none; }
#chevron svg { transition: transform 0.1s; }
#chevron[aria-expanded="true"] svg { transform: rotate(90deg); }
</style>
</head>
<body>
<div class="row">
<button id="chevron" aria-expanded="false" aria-label="Toggle Advanced Search" title="Toggle Advanced Search"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M6 4l4 4-4 4z"/></svg></button>
<input id="filter" type="search" placeholder="Filter repositories (* and ? are wildcards)" aria-label="Filter repositories">
<select id="kind" aria-label="Search for" hidden><option value="package">Package</option><option value="service">Service</option><option value="other">Other</option></select>
</div>
<div id="advanced" class="fields" hidden>
<div id="nameGroup"><label for="name" id="nameLabel">Package name (wildcard * allowed)</label><input id="name" type="text"></div>
<div id="rangeGroup"><label for="range">Version range, e.g. [1.0,2.0) or 1.2</label><input id="range" type="text"></div>
<div id="namespaceGroup" hidden><label for="namespace">Namespace</label><input id="namespace" type="text" value="osgi.identity"></div>
<div id="ldapGroup" hidden><label for="ldap">LDAP filter</label><input id="ldap" type="text" placeholder="(osgi.identity=org.example.*)"></div>
</div>
<div id="error" role="alert"></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const $ = id => document.getElementById(id);
const groups = { package: ['nameGroup', 'rangeGroup'], service: ['nameGroup'], other: ['namespaceGroup', 'ldapGroup'] };
let timer;
function advanced() { return $('chevron').getAttribute('aria-expanded') === 'true'; }
function emit() {
  clearTimeout(timer);
  if (!advanced()) {
    vscode.postMessage({ type: 'filter', text: $('filter').value });
    return;
  }
  vscode.postMessage({ type: 'search', input: {
    kind: $('kind').value, name: $('name').value, range: $('range').value,
    namespace: $('namespace').value, filter: $('ldap').value,
  } });
}
function schedule() { clearTimeout(timer); timer = setTimeout(emit, 300); }
function layout() {
  const open = advanced();
  $('filter').hidden = open;
  $('kind').hidden = !open;
  $('advanced').hidden = !open;
  const visible = groups[$('kind').value];
  for (const id of ['nameGroup', 'rangeGroup', 'namespaceGroup', 'ldapGroup']) $(id).hidden = !visible.includes(id);
  $('nameLabel').textContent = $('kind').value === 'service' ? 'Service interface name' : 'Package name (wildcard * allowed)';
}
$('chevron').addEventListener('click', () => {
  $('chevron').setAttribute('aria-expanded', String(!advanced()));
  $('error').textContent = '';
  layout();
  emit();
});
function expandAdvanced() {
  if (advanced()) { $('name').focus(); return; }
  $('chevron').click();
  $('name').focus();
}
$('kind').addEventListener('change', () => { layout(); emit(); });
for (const id of ['filter', 'name', 'range', 'namespace', 'ldap']) {
  $(id).addEventListener('input', schedule);
  $(id).addEventListener('keydown', event => { if (event.key === 'Enter') emit(); });
}
window.addEventListener('message', event => {
  if (event.data?.type === 'error') $('error').textContent = event.data.message || '';
  if (event.data?.type === 'expandAdvanced') expandAdvanced();
});
layout();
</script>
</body>
</html>`;
    }
}
