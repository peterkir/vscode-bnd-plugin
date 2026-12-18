import * as cp from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';
import * as vscode from 'vscode';
import {
    ExecuteCommandRequest,
    LanguageClient,
    LanguageClientOptions,
    ServerOptions,
    State,
    StreamInfo,
    TransportKind,
} from 'vscode-languageclient/node';
import {
    AutoBuildController,
    AutoBuildState,
    autoBuildCommand,
    autoBuildSetting,
    buildStatusNotification,
    chooseConfigurationTarget,
    classOutputGlob,
    deletedFilesGlob,
    isWorkspaceCacheFile,
    supportsAutoBuild,
    targetFolderDeletionChange,
    targetFolderName,
    workspaceRefreshChange,
} from './autoBuild';
import { cliPaletteVisible, registerCliCommands, setCliPaletteVisible } from './bndCliCommands';
import { registerExplorerView } from './bndExplorer';
import { findBndWorkspaces } from './bndRepositories';
import { registerExportCommand } from './bndExport';
import { isLaunchTarget, registerLaunchSupport, resolveJavaCommandExecutable } from './bndLaunch';
import { registerWorkspaceWizards } from './bndWizards';
import { RepositoriesProvider, registerRepositoriesView } from './bndRepositories';
import { EclipseInstance } from './eclipseCoexistence';
import { registerEclipseCoexistence } from './eclipseCoexistenceUi';
import { EffectivePropertiesProvider, effectiveCommand, parseEffectiveResult } from './effectiveProperties';
import { JarViewerProvider, jarPrintCommand } from './jarViewer';
import { registerResolutionView, ResolutionViewProvider } from './resolutionView';
import { registerSelectionEvaluation } from './selectionEvaluation';
import { registerDependencyCheck } from './dependencyCheck';
import { cmdSelectServerJar, refreshServerJar, resolveServerJar } from './serverJar';
import { BuildInfo, presentServerStatus, presentVersions, ServerKind, ServerStatus } from './serverStatus';
import { ProtocolResyncStream } from './serverStream';
import { registerWorkspacePrompt } from './workspacePrompt';
import { registerRunFiles } from './runFiles';

let client: LanguageClient | undefined;
let clientReady: Promise<void> | undefined;
let serverStatus: ServerStatus = { state: 'stopped' };
let bndStatusItem: vscode.StatusBarItem | undefined;
let autoBuildOutput: vscode.OutputChannel | undefined;
let autoBuild: AutoBuildController | undefined;
let autoBuildSupportedContext: boolean | undefined;
let fileWatchers: vscode.FileSystemWatcher[] = [];
let javaServerStop: (() => void) | undefined;
let activeServerJavaCommand: string | undefined;
let activeServerJavaExecutable: string | undefined;
let configRestartTimer: NodeJS.Timeout | undefined;
export let outputChannel: vscode.LogOutputChannel;
let effectiveProvider: EffectivePropertiesProvider | undefined;
let repositoriesProvider: RepositoriesProvider | undefined;
let resolutionProvider: ResolutionViewProvider | undefined;

export interface JavaVersionInfo {
    valid: boolean;
    major?: number;
    rawVersion?: string;
    executablePath: string;
    error?: string;
}

export function resolveBndrunUri(uri: vscode.Uri): string {
    return uri.toString().replace(/^file:\/\/\/([a-z])%3A/i, 'file:///$1:');
}

/** Summarizes a `bnd.resolve` reply; throws the server's error for a failed resolution. */
export function resolveResultMessage(name: string, result: unknown): string {
    const reply = (result && typeof result === 'object' ? result : {}) as Record<string, unknown>;
    if ('error' in reply) throw new Error(String(reply.error));
    if (reply.success === false) throw new Error(`${name} could not be resolved.`);
    return `bnd resolved ${name}: -runbundles ${reply.written === true ? 'updated' : 'unchanged'}.`;
}

export interface BndExtensionApi {
    getServerStatus(): ServerStatus;
    getParallelEclipse(): EclipseInstance[];
    /** Recomputes the problem markers of open bnd documents; also done after every automatic build. */
    refreshDiagnostics(): Promise<void>;
}

function setServerStatus(status: ServerStatus): void {
    serverStatus = status;
    renderBndStatusItem();
}

function readAutoBuildSetting(): boolean {
    return vscode.workspace.getConfiguration('bnd').get<boolean>(autoBuildSetting, true);
}

function renderAutoBuild(state: AutoBuildState): void {
    if (autoBuildSupportedContext !== state.supported) {
        autoBuildSupportedContext = state.supported;
        void vscode.commands.executeCommand('setContext', 'bnd.build.autoSupported', state.supported);
    }
    renderBndStatusItem();
}

// Commands run from a tree view receive the tree node instead of a Uri.
function commandTarget(arg: vscode.Uri | { uri?: vscode.Uri } | undefined): vscode.Uri | undefined {
    return arg instanceof vscode.Uri ? arg : arg?.uri;
}

function uniqueUris(uris: vscode.Uri[]): vscode.Uri[] {
    return [...new Map(uris.map(uri => [uri.toString(), uri])).values()];
}

/**
 * The server computes diagnostics only when a bnd document is opened, changed or saved, so a build that
 * changed the outcome (for example compiled classes appearing) leaves stale markers. Resending the unchanged
 * text makes it recompute them. didSave would also start another build.
 */
async function refreshBndDiagnostics(): Promise<void> {
    const active = client;
    if (!active) return;
    try {
        await clientReady;
        if (client !== active) return;
        for (const document of vscode.workspace.textDocuments) {
            if (document.isClosed || document.languageId !== 'bnd' || document.uri.scheme !== 'file') continue;
            await active.sendNotification('textDocument/didChange', {
                textDocument: { uri: document.uri.toString(), version: document.version },
                contentChanges: [{ text: document.getText() }],
            });
        }
    } catch (error) {
        outputChannel.appendLine(`Refreshing diagnostics after the build failed: ${error}`);
    }
}

// Reports the workspace refresh to the server, which then builds the stale projects.
async function requestAutoBuild(): Promise<void> {
    const active = client;
    if (!active || !autoBuild?.state.active) return;
    try {
        const roots = await findBndWorkspaces();
        if (!roots.length || client !== active) return;
        await active.sendNotification('workspace/didChangeWatchedFiles', {
            changes: roots.map(root => workspaceRefreshChange(root.toString())),
        });
    } catch (error) {
        outputChannel.appendLine(`Requesting a build after the workspace refresh failed: ${error}`);
    }
}

async function setAutoBuild(enabled: boolean): Promise<void> {
    if (!isServerEnabled()) enabled = false;
    const config = vscode.workspace.getConfiguration('bnd');
    const inspection = config.inspect<boolean>(autoBuildSetting);
    if (inspection?.defaultValue === undefined) {
        const choice = await vscode.window.showWarningMessage(
            'The bnd automatic build setting is not registered. Reload the window to finish updating the extension.',
            'Reload Window');
        if (choice === 'Reload Window') await vscode.commands.executeCommand('workbench.action.reloadWindow');
        return;
    }
    const target = chooseConfigurationTarget(inspection);
    await config.update(autoBuildSetting, enabled,
        target === 'workspace' ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
    await autoBuild?.syncSetting();
    if (autoBuild && !autoBuild.state.supported) {
        void vscode.window.showInformationMessage(
            'The running bnd Language Server has no automatic build. The setting takes effect with an updated server.');
    }
}

function registerAutoBuild(context: vscode.ExtensionContext): void {
    autoBuildOutput = vscode.window.createOutputChannel('bnd Build');
    const output = autoBuildOutput;
    autoBuild = new AutoBuildController({
        readSetting: readAutoBuildSetting,
        send: args => client ? executeServerCommand(client, autoBuildCommand, args) : Promise.reject(new Error(serverUnavailableMessage())),
        log: line => output.appendLine(line),
        changed: renderAutoBuild,
        now: () => Date.now(),
        buildFinished: () => void refreshBndDiagnostics(),
    });
    const targetFolders = vscode.workspace.createFileSystemWatcher(`**/${targetFolderName}`, true, true, false);
    context.subscriptions.push(
        autoBuildOutput,
        targetFolders,
        targetFolders.onDidDelete(uri => {
            const change = targetFolderDeletionChange(uri.toString());
            const active = client;
            if (!change || !active || !autoBuild?.state.active) return;
            void active.sendNotification('workspace/didChangeWatchedFiles', { changes: [change] })
                .then(undefined, error => output.appendLine(`Requesting a build after deleting ${uri.fsPath} failed: ${error}`));
        }),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration(`bnd.${autoBuildSetting}`)) void autoBuild?.syncSetting();
        }),
        vscode.commands.registerCommand('bnd.build.auto.toggle', () => setAutoBuild(!readAutoBuildSetting())),
        vscode.commands.registerCommand('bnd.build.auto.enable', () => setAutoBuild(true)),
        vscode.commands.registerCommand('bnd.build.auto.disable', () => setAutoBuild(false)),
        vscode.commands.registerCommand('bnd.build.auto.showOutput', () => output.show(true)),
        vscode.commands.registerCommand('bnd.build.auto.menu', async () => {
            const enabled = readAutoBuildSetting();
            const actions = [
                {
                    label: enabled ? '$(circle-slash) Disable Automatic Build' : '$(play) Enable Automatic Build',
                    run: () => setAutoBuild(!enabled),
                },
                { label: '$(output) Show Build Output', run: () => output.show(true) },
            ];
            const choice = await vscode.window.showQuickPick(actions, { title: 'bnd Automatic Build' });
            await choice?.run();
        }),
    );
}

function isServerEnabled(): boolean {
    return vscode.workspace.getConfiguration('bnd').get<boolean>('server.enabled', true);
}

async function setServerEnabled(enabled: boolean): Promise<void> {
    if (!enabled) await setAutoBuild(false);
    await vscode.workspace.getConfiguration('bnd').update(
        'server.enabled',
        enabled,
        vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
}

function renderBndStatusItem(): void {
    if (!bndStatusItem) return;
    const serverEnabled = isServerEnabled();
    const autoEnabled = readAutoBuildSetting();
    const cliEnabled = cliPaletteVisible(contextForStatusMenu);
    bndStatusItem.text = '$(bnd-logo)';
    const iconUri = vscode.Uri.joinPath(contextForStatusMenu.extensionUri, 'media', 'bndtools.svg').toString(true);
    // The SVG renders at 265 px; 66 px is 25% of that.
    const tooltip = new vscode.MarkdownString(
        `<img src="${iconUri}" width="66" alt="bnd">\n\n**bnd configuration**\n\n`
        + `- Language Server: **${serverEnabled ? 'On' : 'Off'}**\n`
        + `- Automatic Build: **${serverEnabled && autoEnabled ? 'On' : 'Off'}**\n`
        + `- CLI Commands: **${cliEnabled ? 'On' : 'Off'}**\n\n`
        + `**Versions**\n\n`
        + presentVersions(buildInfo, serverStatus, client?.initializeResult?.serverInfo).join('\n') + '\n\n'
        + `Click to change the configuration.`);
    tooltip.supportHtml = true;
    bndStatusItem.tooltip = tooltip;
    bndStatusItem.backgroundColor = presentServerStatus(serverStatus).error
        ? new vscode.ThemeColor('statusBarItem.errorBackground')
        : undefined;
    bndStatusItem.show();
}

let contextForStatusMenu: vscode.ExtensionContext;
let buildInfo: BuildInfo = { version: 'unknown' };

/** Reads out/build-info.json written by `npm run compile`; falls back to the package.json version. */
export function readBuildInfo(extensionPath: string, version: string): BuildInfo {
    try {
        const info = JSON.parse(fs.readFileSync(path.join(extensionPath, 'out', 'build-info.json'), 'utf8'));
        return {
            version,
            commit: typeof info.commit === 'string' ? info.commit : undefined,
            dirty: info.dirty === true,
        };
    } catch {
        return { version };
    }
}

function serverUnavailableMessage(): string {
    return serverStatus.state === 'disabled'
        ? 'bnd Language Server is disabled. Enable it with the bnd.server.enabled setting.'
        : 'bnd Language Server is not running.';
}

export function activate(context: vscode.ExtensionContext): BndExtensionApi {
    contextForStatusMenu = context;
    buildInfo = readBuildInfo(context.extensionPath, String(context.extension.packageJSON.version ?? 'unknown'));
    outputChannel = vscode.window.createOutputChannel('bnd Language Server', { log: true });
    context.subscriptions.push(outputChannel);
    outputChannel.appendLine(`bnd extension ${buildInfo.version}${buildInfo.commit ? ` (${buildInfo.commit}${buildInfo.dirty ? ', modified' : ''})` : ''}`);
    bndStatusItem = vscode.window.createStatusBarItem('bnd.status.configuration', vscode.StatusBarAlignment.Right, 100);
    bndStatusItem.name = 'bnd Configuration';
    bndStatusItem.command = 'bnd.status.menu';
    renderBndStatusItem();
    context.subscriptions.push(bndStatusItem);
    registerAutoBuild(context);
    const eclipse = registerEclipseCoexistence(context, outputChannel);
    const runFiles = registerRunFiles(context);
    const explorer = registerExplorerView(context, () => void requestAutoBuild(), (capability, uri) => runFiles.can(capability, uri));
    context.subscriptions.push(runFiles.onDidChange(() => explorer.refresh()));
    registerWorkspaceWizards(context, {
        supports: supportsServerCommand,
        execute: async (command, args, token) => {
            await clientReady;
            if (!client) throw new Error(serverUnavailableMessage());
            return executeServerCommand(client, command, args, token);
        },
    });
    // Assigned synchronously (not inside startLanguageClient) so callers awaiting clientReady
    // never observe it as undefined while Java-version detection is still in progress.
    clientReady = startLanguageClient(context).catch(handleLanguageClientError);
    effectiveProvider = new EffectivePropertiesProvider(context, async (document, options, token) => {
        if (!vscode.workspace.isTrusted) throw new Error('Effective properties require a trusted workspace.');
        await clientReady;
        const activeClient = client;
        if (!activeClient?.initializeResult?.capabilities.executeCommandProvider?.commands.includes(effectiveCommand)) {
            throw new Error('Effective properties require an updated Java bnd Language Server. Node and older servers do not support this view.');
        }
        const result = await activeClient.sendRequest(ExecuteCommandRequest.type, {
            command: effectiveCommand,
            arguments: [{ uri: document.uri.toString(), documentVersion: document.version, ...options }],
        }, token);
        if (activeClient !== client) throw new Error('Language server restarted. Refresh Effective properties.');
        return parseEffectiveResult(result);
    });
    context.subscriptions.push(effectiveProvider);
    context.subscriptions.push(new JarViewerProvider(context, async (uri, token) => {
        if (uri.scheme !== 'file') throw new Error('Print requires a JAR file on the local file system.');
        if (!(await supportsServerCommand(jarPrintCommand)) || !client) {
            throw new Error('Print requires an updated Java bnd Language Server. Node and older servers do not support this page.');
        }
        const result = await executeServerCommand(client, jarPrintCommand, [{ uri: uri.toString() }], token) as
            { text?: unknown; error?: unknown } | null;
        if (typeof result?.error === 'string') throw new Error(result.error);
        if (typeof result?.text !== 'string') throw new Error('Incompatible bnd Language Server response.');
        return result.text;
    }));
    registerLaunchSupport(context, {
        supports: supportsServerCommand,
        execute: async (command, args, token) => {
            await clientReady;
            if (!client) throw new Error(serverUnavailableMessage());
            return executeServerCommand(client, command, args, token);
        },
        javaExecutable: () => {
            if (activeServerJavaCommand && !activeServerJavaExecutable) {
                activeServerJavaExecutable = resolveJavaCommandExecutable(activeServerJavaCommand);
            }
            return activeServerJavaExecutable;
        },
    }, outputChannel);
    registerSelectionEvaluation(context, {
        supports: supportsServerCommand,
        execute: async (command, args, token) => {
            await clientReady;
            if (!client) throw new Error(serverUnavailableMessage());
            return executeServerCommand(client, command, args, token);
        },
    });
    registerExportCommand(context, {
        supports: supportsServerCommand,
        execute: async (command, args) => {
            await clientReady;
            if (!client) throw new Error(serverUnavailableMessage());
            return executeServerCommand(client, command, args);
        },
        unavailableMessage: () => client ? undefined : serverUnavailableMessage(),
    }, outputChannel);
    repositoriesProvider = registerRepositoriesView(context, {
        supports: supportsServerCommand,
        execute: async (command, args, token) => {
            await clientReady;
            if (!client) throw new Error(serverUnavailableMessage());
            return executeServerCommand(client, command, args, token);
        },
    }, outputChannel, async entries => {
        await resolutionProvider?.selectRepositoryEntries(entries);
    });
    resolutionProvider = registerResolutionView(context, {
        supports: supportsServerCommand,
        execute: async (command, args, token) => {
            if (command.startsWith('bnd.repositories.') && repositoriesProvider) {
                return repositoriesProvider.execute(command, args[0] as Record<string, unknown>, token);
            }
            await clientReady;
            if (!client) throw new Error(serverUnavailableMessage());
            return executeServerCommand(client, command, args, token);
        },
    });
    context.subscriptions.push(vscode.workspace.onDidGrantWorkspaceTrust(() => {
        void vscode.commands.executeCommand('bnd.server.restart');
    }));

    // Debounced: selecting a server JAR updates several settings in a row.
    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration('bnd.server') || event.affectsConfiguration('bnd.cli.javaExecutable')) {
                clearTimeout(configRestartTimer);
                configRestartTimer = setTimeout(async () => {
                    outputChannel.appendLine('Configuration changed for bnd language server. Restarting...');
                    await stopLanguageClient();
                    clientReady = startLanguageClient(context).catch(handleLanguageClientError);
                }, 300);
            }
        }),
        { dispose: () => clearTimeout(configRestartTimer) },
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('bnd.server.selectJar', () => cmdSelectServerJar(context))
    );
    registerDependencyCheck(context, {
        findJava: () => findCompatibleJavaExecutable(vscode.workspace.getConfiguration('bnd'), 17),
        resolveServerJar: () => resolveServerJar(context, vscode.workspace.getConfiguration('bnd'), () => undefined),
        serverStatus: () => serverStatus,
        showOutput: () => outputChannel.show(),
    });

    // Command to restart language server
    context.subscriptions.push(
        vscode.commands.registerCommand('bnd.server.restart', async () => {
            await stopLanguageClient();
            await startLanguageClient(context);
            vscode.window.showInformationMessage(isServerEnabled() ? 'bnd Language Server restarted.' : serverUnavailableMessage());
        })
    );

    // The setting change restarts or stops the server through the configuration listener above.
    context.subscriptions.push(
        vscode.commands.registerCommand('bnd.server.toggle', () => setServerEnabled(!isServerEnabled())),
        vscode.commands.registerCommand('bnd.server.menu', async () => {
            const enabled = isServerEnabled();
            const actions = [
                {
                    label: enabled ? '$(circle-slash) Disable Language Server' : '$(play) Enable Language Server',
                    run: () => setServerEnabled(!enabled),
                },
                ...(enabled ? [{
                    label: '$(debug-restart) Restart Language Server',
                    run: () => vscode.commands.executeCommand('bnd.server.restart'),
                }] : []),
                { label: '$(checklist) Check Dependencies', run: () => vscode.commands.executeCommand('bnd.dependencies.check') },
                { label: '$(output) Show Output', run: () => outputChannel.show() },
            ];
            const version = serverStatus.state === 'running' ? client?.initializeResult?.serverInfo?.version : undefined;
            const title = presentServerStatus(serverStatus).tooltip + (version ? ` - ${version}` : '');
            const choice = await vscode.window.showQuickPick(actions, { title });
            await choice?.run();
        }),
        vscode.commands.registerCommand('bnd.status.menu', async () => {
            interface ConfigurationPick extends vscode.QuickPickItem {
                id: 'language-server' | 'auto-build' | 'cli-commands';
            }
            const serverEnabled = isServerEnabled();
            const autoEnabled = serverEnabled && readAutoBuildSetting();
            const cliEnabled = cliPaletteVisible(context);
            const items: ConfigurationPick[] = [
                { id: 'language-server', label: 'Language Server', description: 'Start and stop the bnd language server', picked: serverEnabled },
                { id: 'auto-build', label: 'Automatic Build', description: 'Build affected bnd projects incrementally', picked: autoEnabled },
                { id: 'cli-commands', label: 'CLI Commands', description: 'Show bnd CLI commands in the Command Palette', picked: cliEnabled },
            ];
            const quickPick = vscode.window.createQuickPick<ConfigurationPick>();
            quickPick.title = 'bnd Configuration';
            quickPick.canSelectMany = true;
            quickPick.items = items;
            quickPick.selectedItems = items.filter(item => item.picked);
            quickPick.placeholder = 'Switch configurations on or off';

            const choice = await new Promise<readonly ConfigurationPick[] | undefined>(resolve => {
                quickPick.onDidAccept(() => resolve(quickPick.selectedItems));
                quickPick.onDidHide(() => resolve(undefined));
                quickPick.show();
            });
            quickPick.dispose();
            if (!choice) return;

            const enabled = new Set(choice.map(item => item.id));
            const serverEnabledNext = enabled.has('language-server');
            const autoEnabledNext = serverEnabledNext && enabled.has('auto-build');
            const cliEnabledNext = enabled.has('cli-commands');

            await setServerEnabled(serverEnabledNext);
            await setAutoBuild(autoEnabledNext);
            await setCliPaletteVisible(context, cliEnabledNext);
            if (!serverEnabledNext && enabled.has('auto-build')) {
                await vscode.window.showInformationMessage('Automatic Build was turned off because the bnd Language Server is off.');
            }
        })
    );

    // LSP-backed helper commands
    context.subscriptions.push(
        vscode.commands.registerCommand('bnd.lsp.resolve', async (arg?: vscode.Uri | { uri?: vscode.Uri }, selection?: unknown) => {
            // A tree view passes the clicked item and the whole selection.
            const picked = Array.isArray(selection) && selection.length > 1
                ? selection.map(item => commandTarget(item as vscode.Uri | { uri?: vscode.Uri }))
                : [commandTarget(arg) ?? vscode.window.activeTextEditor?.document.uri];
            const targets = uniqueUris(picked.filter((uri): uri is vscode.Uri =>
                !!uri && uri.scheme === 'file' && isLaunchTarget(uri.fsPath)));
            if (!targets.length) {
                vscode.window.showWarningMessage('Please open or select a .bndrun or bnd.bnd file to resolve.');
                return;
            }
            if (!client) {
                vscode.window.showErrorMessage(serverUnavailableMessage());
                return;
            }
            try {
                if (!(await supportsServerCommand('bnd.resolve'))) {
                    vscode.window.showWarningMessage('The selected bnd Language Server does not support resolution.');
                    return;
                }
                const active = client;
                const done: string[] = [];
                const failed: string[] = [];
                for (const targetUri of targets) {
                    const document = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === targetUri.toString());
                    if (document?.isDirty) await document.save();
                    const name = path.basename(targetUri.fsPath);
                    try {
                        const res = await vscode.window.withProgress({
                            location: vscode.ProgressLocation.Notification,
                            title: `bnd: resolving ${name}`,
                        }, () => active.sendRequest('workspace/executeCommand', {
                            command: 'bnd.resolve',
                            arguments: [resolveBndrunUri(targetUri)],
                        }));
                        done.push(resolveResultMessage(name, res));
                    } catch (err: any) {
                        const message = String(err?.message ?? err);
                        failed.push(message.startsWith('Resolution failed') ? message : `Resolution failed: ${message}`);
                    }
                }
                if (targets.length === 1) {
                    if (failed.length) vscode.window.showErrorMessage(failed[0]);
                    else vscode.window.showInformationMessage(done[0]);
                } else {
                    if (failed.length) vscode.window.showErrorMessage(`${failed.length} of ${targets.length} resolutions failed: ${failed.join(' | ')}`);
                    else vscode.window.showInformationMessage(`bnd resolved ${targets.length} files.`);
                }
            } catch (err: any) {
                vscode.window.showErrorMessage(`Resolution failed: ${err?.message ?? err}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('bnd.lsp.buildProject', async (arg?: vscode.Uri | { uri?: vscode.Uri }) => {
            const targetUri = commandTarget(arg) ?? vscode.window.activeTextEditor?.document.uri;
            if (!targetUri) {
                vscode.window.showWarningMessage('Please open a bnd file in a project.');
                return;
            }
            if (!client) {
                vscode.window.showErrorMessage(serverUnavailableMessage());
                return;
            }
            try {
                // The workspace folder itself is not a project: build all of its projects.
                const workspace = (await findBndWorkspaces()).some(root => root.toString() === targetUri.toString());
                const command = workspace ? 'bnd.build.workspace' : 'bnd.build.project';
                if (!(await supportsServerCommand(command))) {
                    vscode.window.showWarningMessage('The selected bnd Language Server does not support project builds.');
                    return;
                }
                const res = await client.sendRequest('workspace/executeCommand', {
                    command,
                    arguments: [targetUri.toString()],
                });
                vscode.window.showInformationMessage(`bnd ${workspace ? 'workspace' : 'project'} build result: ${JSON.stringify(res)}`);
            } catch (err: any) {
                vscode.window.showErrorMessage(`Build failed: ${err?.message ?? err}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('bnd.lsp.cleanProject', async (arg?: vscode.Uri | { uri?: vscode.Uri }) => {
            const targetUri = commandTarget(arg) ?? vscode.window.activeTextEditor?.document.uri;
            if (!targetUri) {
                vscode.window.showWarningMessage('Please open a bnd file in a project or workspace.');
                return;
            }
            if (!client) {
                vscode.window.showErrorMessage(serverUnavailableMessage());
                return;
            }
            try {
                if (!(await supportsServerCommand('bnd.build.clean'))) {
                    vscode.window.showWarningMessage('The selected bnd Language Server does not support clean.');
                    return;
                }
                const res: any = await client.sendRequest('workspace/executeCommand', {
                    command: 'bnd.build.clean',
                    arguments: [targetUri.toString()],
                });
                if (res && typeof res === 'object' && 'error' in res) {
                    throw new Error(String(res.error));
                }
                const cleaned: string[] = Array.isArray(res?.cleanedProjects) ? res.cleanedProjects : [];
                const errors: string[] = Array.isArray(res?.errors) ? res.errors : [];
                if (errors.length) {
                    vscode.window.showWarningMessage(`bnd clean finished with errors: ${errors.join('; ')}`);
                } else {
                    vscode.window.showInformationMessage(`bnd cleaned ${cleaned.length} project(s): ${cleaned.join(', ')}`);
                }
            } catch (err: any) {
                vscode.window.showErrorMessage(`Clean failed: ${err?.message ?? err}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('bnd.lsp.baseline', async (arg?: vscode.Uri | { uri?: vscode.Uri }) => {
            const targetUri = commandTarget(arg) ?? vscode.window.activeTextEditor?.document.uri;
            if (!targetUri) {
                vscode.window.showWarningMessage('Please open a bnd file in a project.');
                return;
            }
            if (!client) {
                vscode.window.showErrorMessage(serverUnavailableMessage());
                return;
            }
            try {
                if (!(await supportsServerCommand('bnd.baseline'))) {
                    vscode.window.showWarningMessage('The selected bnd Language Server does not support baselining.');
                    return;
                }
                const res: any = await client.sendRequest('workspace/executeCommand', {
                    command: 'bnd.baseline',
                    arguments: [targetUri.toString()],
                });
                if (res && typeof res === 'object' && 'error' in res) {
                    throw new Error(String(res.error));
                }
                const bundles: any[] = Array.isArray(res?.bundles) ? res.bundles : [];
                const errors: string[] = Array.isArray(res?.errors) ? res.errors : [];
                outputChannel.appendLine(`bnd baseline ${targetUri.fsPath}`);
                for (const bundle of bundles) {
                    if (bundle.baselined === false) {
                        outputChannel.appendLine(`  ${bundle.bsn}: not baselined (${bundle.reason ?? 'no baseline jar'})`);
                        continue;
                    }
                    const marker = bundle.mismatch ? '*' : ' ';
                    const suggest = bundle.mismatch && bundle.suggestedVersion ? ` suggests ${bundle.suggestedVersion}` : '';
                    outputChannel.appendLine(`${marker} ${bundle.bsn} ${bundle.newerVersion}-${bundle.olderVersion}${suggest}`);
                    for (const pkg of Array.isArray(bundle.packages) ? bundle.packages : []) {
                        if (pkg.delta === 'UNCHANGED' && !pkg.mismatch) {
                            continue;
                        }
                        outputChannel.appendLine(`${pkg.mismatch ? '*' : ' '}   ${pkg.name} ${pkg.delta} ${pkg.newerVersion} ${pkg.olderVersion ?? '-'} suggest ${pkg.suggestedVersion ?? 'ok'}`);
                    }
                }
                for (const error of errors) {
                    outputChannel.appendLine(`  error: ${error}`);
                }
                const mismatched = bundles.filter(b => b.mismatch).map(b => `${b.bsn} -> ${b.suggestedVersion ?? '?'}`);
                if (errors.length) {
                    outputChannel.show(true);
                    vscode.window.showErrorMessage(`bnd baseline reported errors: ${errors.join('; ')}`);
                } else if (mismatched.length) {
                    outputChannel.show(true);
                    vscode.window.showWarningMessage(`bnd baseline mismatch: ${mismatched.join(', ')}`);
                } else if (bundles.every(b => b.baselined === false)) {
                    vscode.window.showWarningMessage(`bnd baseline: ${bundles.map(b => b.reason).filter(Boolean).join('; ') || 'no baseline JAR available'}`);
                } else {
                    vscode.window.showInformationMessage(`bnd baseline OK for ${bundles.map(b => b.bsn).join(', ')}`);
                }
            } catch (err: any) {
                vscode.window.showErrorMessage(`Baseline failed: ${err?.message ?? err}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('bnd.lsp.expandMacro', async () => {
            const editor = vscode.window.activeTextEditor;
            const selected = editor && !editor.selection.isEmpty && editor.selection.isSingleLine
                ? editor.document.getText(editor.selection).trim() : '';
            const expr = await vscode.window.showInputBox({
                prompt: 'Enter bnd macro expression to evaluate (e.g. ${bsn} or ${tstamp})',
                value: selected || '${tstamp}',
            });
            if (!expr) {
                return;
            }
            if (!client) {
                vscode.window.showErrorMessage(serverUnavailableMessage());
                return;
            }
            try {
                if (!(await supportsServerCommand('bnd.macro.expand'))) {
                    vscode.window.showWarningMessage('The selected bnd Language Server does not support macro evaluation.');
                    return;
                }
                const targetUri = editor?.document.uri?.toString();
                const args = targetUri ? [expr, targetUri] : [expr];
                const res: any = await client.sendRequest('workspace/executeCommand', {
                    command: 'bnd.macro.expand',
                    arguments: args,
                });
                vscode.window.showInformationMessage(`Result: ${res?.result ?? JSON.stringify(res)}`);
            } catch (err: any) {
                vscode.window.showErrorMessage(`Evaluation failed: ${err?.message ?? err}`);
            }
        })
    );

    // Register bnd CLI commands
    registerCliCommands(context);
    registerWorkspacePrompt(context);
    return {
        getServerStatus: () => serverStatus,
        getParallelEclipse: () => eclipse.getDetected(),
        refreshDiagnostics: refreshBndDiagnostics,
    };
}

export function executeServerCommand(activeClient: LanguageClient, command: string, args: unknown[],
    token?: vscode.CancellationToken): Promise<unknown> {
    return activeClient.sendRequest(ExecuteCommandRequest.type, { command, arguments: args }, token);
}

function stripQuotes(value: string): string {
    const trimmed = value.trim();
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
        return trimmed.slice(1, -1).trim();
    }
    return trimmed;
}

export function normalizePath(rawPath: string): string {
    let p = rawPath.trim();
    // Convert MSYS / Git Bash POSIX drive prefix (/c/... -> C:/...)
    if (process.platform === 'win32' && /^\/[a-zA-Z]\//.test(p)) {
        p = `${p.charAt(1).toUpperCase()}:${p.slice(2)}`;
    }
    return p;
}

export function inspectJavaExecutable(javaExec: string): JavaVersionInfo {
    const normalized = normalizePath(stripQuotes(javaExec));
    try {
        const res = cp.spawnSync(normalized, ['-version'], {
            encoding: 'utf8',
            timeout: 5000,
            windowsHide: true,
        });
        if (res.error) {
            return {
                valid: false,
                executablePath: normalized,
                error: res.error.message,
            };
        }
        const output = `${res.stderr || ''}\n${res.stdout || ''}`;
        const match = output.match(/(?:java|openjdk|version)\s*(?:version\s*)?"?([0-9]+(?:\.[0-9_]+)*)"?/i);
        if (!match) {
            return {
                valid: false,
                executablePath: normalized,
                error: output.trim() ? `Unexpected version output: ${output.trim()}` : 'No output from java -version',
            };
        }
        const rawVersion = match[1];
        let major = parseInt(rawVersion.split('.')[0], 10);
        if (major === 1) {
            const parts = rawVersion.split('.');
            major = parts.length > 1 ? parseInt(parts[1], 10) : 1;
        }
        return {
            valid: !isNaN(major),
            major,
            rawVersion,
            executablePath: normalized,
        };
    } catch (err: any) {
        return {
            valid: false,
            executablePath: normalized,
            error: err?.message ?? String(err),
        };
    }
}

export function findCompatibleJavaExecutable(
    config: vscode.WorkspaceConfiguration,
    minVersion = 17
): { selected?: JavaVersionInfo; allAttempted: JavaVersionInfo[] } {
    const candidates: string[] = [];

    // 1. Explicit server configuration
    const serverJava = config.get<string>('server.javaExecutable')?.trim();
    if (serverJava) {
        candidates.push(serverJava);
    }

    // 2. CLI java configuration (if specified and not generic default)
    const cliJava = config.get<string>('cli.javaExecutable')?.trim();
    if (cliJava && cliJava !== 'java') {
        candidates.push(cliJava);
    }

    // 3. VS Code java.configuration.runtimes
    const javaConfigRuntimes = vscode.workspace.getConfiguration('java').get<unknown>('configuration.runtimes', []);
    if (Array.isArray(javaConfigRuntimes)) {
        for (const entry of javaConfigRuntimes) {
            if (typeof entry === 'object' && entry !== null && 'path' in entry && typeof (entry as any).path === 'string') {
                const runtimePath = (entry as any).path;
                const binCandidate = path.join(normalizePath(runtimePath), 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
                candidates.push(binCandidate);
            }
        }
    }

    // 4. JAVA_HOME environment variable
    const javaHome = process.env['JAVA_HOME']?.trim();
    if (javaHome) {
        const binCandidate = path.join(normalizePath(javaHome), 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
        candidates.push(binCandidate);
    }

    // 5. Default PATH 'java'
    candidates.push('java');

    const attempted: JavaVersionInfo[] = [];
    const seen = new Set<string>();

    for (const rawCandidate of candidates) {
        const candidate = normalizePath(stripQuotes(rawCandidate));
        const key = candidate.toLowerCase();
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);

        const info = inspectJavaExecutable(candidate);
        attempted.push(info);
        if (info.valid && (info.major ?? 0) >= minVersion) {
            return { selected: info, allAttempted: attempted };
        }
    }

    return { selected: undefined, allAttempted: attempted };
}

/**
 * A running JVM keeps its -jar file open, and on Windows that blocks the bnd build from
 * replacing it, so a custom bnd.server.jar (typically a build output) is launched from a copy.
 */
export function copyCustomServerJar(context: vscode.ExtensionContext, jarPath: string): string {
    try {
        const stat = fs.statSync(jarPath);
        const copyDir = path.join(context.globalStorageUri.fsPath, 'server-jar');
        fs.mkdirSync(copyDir, { recursive: true });
        const baseName = path.basename(jarPath, '.jar');
        const copyName = `${baseName}-${Math.floor(stat.mtimeMs)}-${stat.size}.jar`;
        const copyPath = path.join(copyDir, copyName);
        if (!fs.existsSync(copyPath)) {
            fs.copyFileSync(jarPath, copyPath);
        }
        for (const entry of fs.readdirSync(copyDir)) {
            if (entry !== copyName && entry.startsWith(`${baseName}-`) && entry.endsWith('.jar')) {
                // Copies still used by other windows are locked; those are cleaned up on a later start.
                fs.rm(path.join(copyDir, entry), { force: true }, () => undefined);
            }
        }
        outputChannel?.appendLine(`Launching copy of custom server JAR ${jarPath} from ${copyPath}`);
        return copyPath;
    } catch (err) {
        outputChannel?.appendLine(`Could not copy custom server JAR ${jarPath}, launching it directly: ${err}`);
        return jarPath;
    }
}

export const defaultXmlEntityLimitJvmArgs: readonly string[] = [
    '-Djdk.xml.maxGeneralEntitySizeLimit=0',
    '-Djdk.xml.totalEntitySizeLimit=0',
    '-Djdk.xml.entityExpansionLimit=0',
];

/**
 * Prepends JDK 24+ JAXP entity-limit overrides so large P2/OSGi repository XML
 * indexes can be parsed, while letting explicit user settings in bnd.server.jvmArgs win.
 */
export function buildServerJvmArgs(userArgs: readonly string[]): string[] {
    const defaults = defaultXmlEntityLimitJvmArgs.filter(flag => {
        const prefix = flag.slice(0, flag.indexOf('=') + 1);
        return !userArgs.some(arg => arg.startsWith(prefix));
    });
    return [...defaults, ...userArgs];
}

/**
 * Picks the working directory for the Java language server process: the first existing
 * local workspace folder, or a writable fallback when no folder is open. Without an
 * explicit cwd, GUI-launched VS Code instances inherit a read-only directory (such as `/`
 * on macOS), which breaks bnd plugins that resolve relative paths against `user.dir`
 * (for example `BndPomRepository` in `-standalone` `.bndrun` files).
 */
export function resolveServerCwd(
    workspaceFolders: readonly vscode.WorkspaceFolder[] | undefined,
    fallbackDir?: string
): string | undefined {
    for (const folder of workspaceFolders ?? []) {
        if (folder.uri.scheme !== 'file') continue;
        try {
            if (fs.statSync(folder.uri.fsPath).isDirectory()) return folder.uri.fsPath;
        } catch {
            // Skip missing or inaccessible workspace folders.
        }
    }
    if (!fallbackDir) return undefined;
    try {
        fs.mkdirSync(fallbackDir, { recursive: true });
        return fallbackDir;
    } catch {
        return undefined;
    }
}

async function startLanguageClient(context: vscode.ExtensionContext): Promise<void> {
    activeServerJavaCommand = undefined;
    activeServerJavaExecutable = undefined;
    const config = vscode.workspace.getConfiguration('bnd');
    if (!config.get<boolean>('server.enabled', true)) {
        outputChannel.appendLine('bnd Language Server is disabled by bnd.server.enabled.');
        setServerStatus({ state: 'disabled' });
        autoBuild?.stop();
        effectiveProvider?.refresh();
        repositoriesProvider?.refresh();
        resolutionProvider?.refresh();
        return;
    }
    const mode = config.get<string>('server.mode', 'java');
    let kind: ServerKind = mode === 'java' || mode === 'socket' ? mode : 'node';
    setServerStatus({ state: 'starting', kind });

    let serverOptions: ServerOptions;
    let launchedJar: ReturnType<typeof resolveServerJar> | undefined;

    if (mode === 'socket') {
        const port = config.get<number>('server.socketPort', 5007);
        serverOptions = () => {
            const socket = net.connect({ port, host: '127.0.0.1' });
            const streamInfo: StreamInfo = {
                writer: socket,
                reader: socket,
            };
            return Promise.resolve(streamInfo);
        };
    } else if (mode === 'java') {
        const resolved = resolveServerJar(context, config, message => {
            outputChannel.appendLine(message);
            void vscode.window.showWarningMessage(message);
        });
        const jarPath = resolved.isLocalBuild ? copyCustomServerJar(context, resolved.path) : resolved.path;
        outputChannel.appendLine(`bnd Language Server JAR source: ${resolved.origin}`);
        launchedJar = resolved;

        if (!fs.existsSync(jarPath)) {
            outputChannel.appendLine(`bnd Language Server JAR not found at ${jarPath}. Falling back to Node.js server.`);
            vscode.window.showWarningMessage(
                `bnd Language Server JAR not found at ${jarPath}. Falling back to Node.js server.`
            );
            kind = 'node';
            serverOptions = createNodeServerOptions(context);
        } else {
            // Verify Java runtime availability and version (Java 17+)
            const { selected: javaInfo, allAttempted } = findCompatibleJavaExecutable(config, 17);

            if (!javaInfo) {
                const diagLines = allAttempted.map(
                    a => `  - ${a.executablePath}: ${a.error ? a.error : `Java ${a.rawVersion} (major: ${a.major})`}`
                ).join('\n');

                outputChannel.appendLine(
                    `bnd Language Server JAR requires Java 17+, but no compatible Java runtime was found:\n${diagLines}\nFalling back to Node.js server.`
                );

                const foundMsg = allAttempted.find(a => a.major !== undefined)
                    ? `found Java ${allAttempted.find(a => a.major !== undefined)!.major}`
                    : 'no Java runtime found';

                void vscode.window.showWarningMessage(
                    `bnd Language Server requires Java 17+ (${foundMsg}). Falling back to Node.js server.`,
                    'Check Dependencies',
                    'Select Java Runtime',
                    'Open Settings'
                ).then(action => {
                    if (action === 'Check Dependencies') {
                        void vscode.commands.executeCommand('bnd.dependencies.check');
                    } else if (action === 'Select Java Runtime') {
                        void vscode.commands.executeCommand('bnd.cli.selectJavaRuntime');
                    } else if (action === 'Open Settings') {
                        void vscode.commands.executeCommand('workbench.action.openSettings', 'bnd.server');
                    }
                });

                kind = 'node';
                serverOptions = createNodeServerOptions(context);
            } else {
                outputChannel.appendLine(
                    `Starting bnd Language Server JAR with Java ${javaInfo.major} (${javaInfo.rawVersion}) at "${javaInfo.executablePath}"`
                );

                const jvmArgs = buildServerJvmArgs(config.get<string[]>('server.jvmArgs', []));
                const cwd = resolveServerCwd(vscode.workspace.workspaceFolders, context.globalStorageUri.fsPath);
                activeServerJavaCommand = javaInfo.executablePath;
                serverOptions = () => Promise.resolve(spawnJavaServer(javaInfo.executablePath, [...jvmArgs, '-jar', jarPath], cwd));
            }
        }
    } else {
        serverOptions = createNodeServerOptions(context);
    }

    // Download in parallel to the start, so startup never waits on the network.
    if (launchedJar?.pending) {
        void refreshServerJar(context, launchedJar.pending, launchedJar.path);
    }

    disposeFileWatchers();
    fileWatchers = [
        vscode.workspace.createFileSystemWatcher('**/*.{bnd,bndrun,mvn,packageinfo}'),
        // Compiled classes drive incremental builds in the server.
        vscode.workspace.createFileSystemWatcher(classOutputGlob),
        // Only deletions: creations and changes of other files do not reach the server.
        vscode.workspace.createFileSystemWatcher(deletedFilesGlob, true, true, false),
    ];
    const clientOptions: LanguageClientOptions = {
        documentSelector: [{ scheme: 'file', language: 'bnd' }],
        initializationOptions: { workspaceTrusted: vscode.workspace.isTrusted, driver: 'vscode', autoBuild: readAutoBuildSetting() },
        outputChannel,
        synchronize: {
            fileEvents: fileWatchers,
        },
        middleware: {
            workspace: {
                didChangeWatchedFile: (event, next) => isWorkspaceCacheFile(event.uri) ? Promise.resolve() : next(event),
            },
        },
        initializationFailedHandler: (error) => {
            const msg = error instanceof Error ? (error.stack || error.message) : String(error);
            outputChannel.appendLine(`LSP initialization error: ${msg}`);
            outputChannel.show(true);
            return false;
        },
    };

    const started = new LanguageClient(
        'bndLanguageServer',
        'bnd Language Server',
        serverOptions,
        clientOptions
    );
    client = started;
    client.onDidChangeState(event => {
        // Like the library's own child-process handling: give the server 2 s to honor `exit`.
        if (event.newState === State.Stopped && javaServerStop) setTimeout(javaServerStop, 2000);
        if (client !== started) return;
        if (event.newState === State.Stopped) {
            setServerStatus({ state: 'stopped' });
            autoBuild?.stop();
        } else setServerStatus({ state: event.newState === State.Running ? 'running' : 'starting', kind });
    });
    started.onNotification(buildStatusNotification, params => {
        if (client === started) autoBuild?.handleStatus(params);
    });

    clientReady = client.start();
    context.subscriptions.push({
        dispose: () => {
            if (client) {
                client.stop();
            }
        },
    });
    await clientReady;
    if (client === started) {
        const info = started.initializeResult?.serverInfo;
        outputChannel.appendLine(`${info?.name ?? 'bnd Language Server'} ${info?.version ?? '(version unknown)'} running (${kind})`);
        renderBndStatusItem();
    }
    effectiveProvider?.refresh();
    repositoriesProvider?.refresh();
    resolutionProvider?.refresh();
    if (client === started) await autoBuild?.start(supportsAutoBuild(started.initializeResult?.capabilities.experimental));
}

function disposeFileWatchers(): void {
    for (const watcher of fileWatchers) watcher.dispose();
    fileWatchers = [];
}

async function supportsServerCommand(command: string): Promise<boolean> {
    await clientReady;
    return client?.initializeResult?.capabilities.executeCommandProvider?.commands.includes(command) ?? false;
}

// LanguageClient.stop() rejects while the client is starting and after a failed start.
async function stopLanguageClient(): Promise<void> {
    const active = client;
    if (!active) return;
    await clientReady?.then(undefined, () => undefined);
    client = undefined;
    clientReady = undefined;
    activeServerJavaCommand = undefined;
    activeServerJavaExecutable = undefined;
    autoBuild?.stop();
    try {
        await active.stop();
    } catch (err) {
        outputChannel.appendLine(`bnd Language Server did not stop cleanly: ${err}`);
        javaServerStop?.();
    }
    disposeFileWatchers();
}

// bnd workspace plugins may print to System.out, which the Java server shares with the protocol.
// Stray output is logged and skipped instead of terminating the connection.
function spawnJavaServer(command: string, args: string[], cwd?: string): StreamInfo {
    const child = cp.spawn(command, args, { env: process.env, cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    const log = (prefix: string, data: Buffer | string) => {
        for (const line of data.toString().split(/\r?\n/)) if (line.trim()) outputChannel.appendLine(`${prefix}${line}`);
    };
    child.stderr.on('data', data => log('', data));
    const reader = child.stdout.pipe(new ProtocolResyncStream(text => log('[stdout] ', text)));
    child.on('exit', (code, signal) => {
        outputChannel.appendLine(`bnd Language Server process exited (${signal ?? code}).`);
        reader.end();
        // A stop requested by the extension ends with code 0 or a kill signal it sent itself.
        if (code !== null && code !== 0 && !child.killed) {
            void vscode.window.showErrorMessage(
                `The bnd Language Server process exited unexpectedly (code ${code}). See the output for the reason, for example a Java version that is too old or a damaged JAR.`,
                'Check Dependencies',
                'Show Output',
            ).then(action => {
                if (action === 'Check Dependencies') void vscode.commands.executeCommand('bnd.dependencies.check');
                else if (action === 'Show Output') outputChannel.show();
            });
        }
    });
    javaServerStop = () => {
        if (child.exitCode === null && !child.killed) child.kill();
    };
    return { reader, writer: child.stdin, detached: false };
}

function handleLanguageClientError(error: unknown): void {
    const message = error instanceof Error ? (error.stack || error.message) : String(error);
    outputChannel.appendLine(`Language Server startup failed:\n${message}`);
    outputChannel.show(true);
    setServerStatus({ state: 'failed', message: error instanceof Error ? error.message : String(error) });
    void vscode.window.showErrorMessage(`bnd Language Server failed to start: ${error instanceof Error ? error.message : error}`, 'Check Dependencies')
        .then(action => {
            if (action) void vscode.commands.executeCommand('bnd.dependencies.check');
        });
}

function createNodeServerOptions(context: vscode.ExtensionContext): ServerOptions {
    const serverModule = context.asAbsolutePath(path.join('server', 'out', 'server.js'));
    return {
        run: {
            module: serverModule,
            transport: TransportKind.ipc,
        },
        debug: {
            module: serverModule,
            transport: TransportKind.ipc,
            options: { execArgv: ['--nolazy', '--inspect=6009'] },
        },
    };
}

export function deactivate(): Thenable<void> | undefined {
    return client ? client.stop() : undefined;
}
