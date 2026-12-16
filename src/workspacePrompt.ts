import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { declaresStandalone } from './bndRepositories';

export const dismissedWorkspacesStateKey = 'bnd.workspacePrompt.dismissed';
export const pendingFocusStateKey = 'bnd.workspacePrompt.pendingFocus';
export const bndActivityCommand = 'workbench.view.extension.bnd';

export type WorkspacePromptChoice = 'Add to Workspace' | 'Open Workspace' | "Don't Ask Again" | undefined;

export interface WorkspacePromptDocument {
    readonly uri: vscode.Uri;
    readonly languageId: string;
    getText(): string;
}

export interface WorkspacePromptUI {
    folders(): readonly vscode.Uri[];
    prompt(message: string, actions: readonly WorkspacePromptChoice[]): Promise<WorkspacePromptChoice>;
    addFolder(root: vscode.Uri): boolean;
    openFolder(root: vscode.Uri): Promise<void>;
    focusBndActivity(): Promise<void>;
    getDismissed(): readonly string[];
    setDismissed(roots: readonly string[]): Promise<void>;
    getPendingFocus(): string | undefined;
    setPendingFocus(root: string | undefined): Promise<void>;
}

function canonicalPath(fsPath: string): string {
    const resolved = path.resolve(fsPath);
    try {
        return fs.realpathSync(resolved);
    } catch {
        return resolved;
    }
}

export function isBndFileDocument(document: WorkspacePromptDocument): boolean {
    if (document.uri.scheme !== 'file') return false;
    if (document.languageId === 'bnd') return true;
    const lower = document.uri.fsPath.toLowerCase();
    return lower.endsWith('.bnd') || lower.endsWith('.bndrun');
}

/**
 * Walks up from `filePath` to find the nearest ancestor directory containing `cnf/build.bnd`.
 */
export async function findEnclosingBndWorkspace(filePath: string): Promise<string | undefined> {
    let dir = path.dirname(path.resolve(filePath));
    while (true) {
        try {
            const stat = await vscode.workspace.fs.stat(vscode.Uri.file(path.join(dir, 'cnf', 'build.bnd')));
            if (stat.type & vscode.FileType.File) return dir;
        } catch {
            // No cnf/build.bnd at this level.
        }
        const parent = path.dirname(dir);
        if (parent === dir) return undefined;
        dir = parent;
    }
}

export function isWorkspaceLoaded(workspaceRoot: string, folders: readonly vscode.Uri[]): boolean {
    const target = canonicalPath(workspaceRoot);
    return folders.some(folder => folder.scheme === 'file' && canonicalPath(folder.fsPath) === target);
}

export class BndWorkspacePromptController {
    private readonly prompted = new Set<string>();
    private readonly inFlight = new Set<string>();

    constructor(private readonly ui: WorkspacePromptUI) {}

    async applyPendingFocus(): Promise<boolean> {
        const pending = this.ui.getPendingFocus();
        if (!pending) return false;
        await this.ui.setPendingFocus(undefined);
        if (!isWorkspaceLoaded(pending, this.ui.folders())) return false;
        await this.ui.focusBndActivity();
        return true;
    }

    async maybePromptForDocument(document: WorkspacePromptDocument | undefined): Promise<WorkspacePromptChoice> {
        if (!document || !isBndFileDocument(document)) return undefined;

        const filePath = document.uri.fsPath;
        if (await declaresStandalone(filePath, new Set(), document.getText())) return undefined;

        const wsRoot = await findEnclosingBndWorkspace(filePath);
        if (!wsRoot) return undefined;

        if (isWorkspaceLoaded(wsRoot, this.ui.folders())) return undefined;

        const key = canonicalPath(wsRoot);
        if (this.prompted.has(key) || this.inFlight.has(key)) return undefined;
        if (this.ui.getDismissed().some(item => canonicalPath(item) === key)) return undefined;

        this.inFlight.add(key);
        try {
            const label = path.basename(wsRoot);
            const message = `${path.basename(filePath)} belongs to bnd workspace "${label}" (${wsRoot}), which is not loaded. Load this bnd workspace?`;
            const choice = await this.ui.prompt(message, ['Add to Workspace', 'Open Workspace', "Don't Ask Again"]);
            this.prompted.add(key);

            if (choice === 'Add to Workspace') {
                if (this.ui.addFolder(vscode.Uri.file(wsRoot))) {
                    await this.ui.focusBndActivity();
                }
            } else if (choice === 'Open Workspace') {
                await this.ui.setPendingFocus(wsRoot);
                await this.ui.openFolder(vscode.Uri.file(wsRoot));
            } else if (choice === "Don't Ask Again") {
                const existing = this.ui.getDismissed();
                if (!existing.some(item => canonicalPath(item) === key)) {
                    await this.ui.setDismissed([...existing, wsRoot]);
                }
            }
            return choice;
        } finally {
            this.inFlight.delete(key);
        }
    }
}

export function registerWorkspacePrompt(context: vscode.ExtensionContext): BndWorkspacePromptController {
    const ui: WorkspacePromptUI = {
        folders: () => vscode.workspace.workspaceFolders?.map(folder => folder.uri) ?? [],
        prompt: async (message, actions) => {
            const items = actions.filter((action): action is Exclude<WorkspacePromptChoice, undefined> => !!action);
            return await vscode.window.showInformationMessage(message, ...items);
        },
        addFolder: root => vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders?.length ?? 0, 0, { uri: root }),
        openFolder: async root => {
            await vscode.commands.executeCommand('vscode.openFolder', root, false);
        },
        focusBndActivity: async () => {
            await vscode.commands.executeCommand(bndActivityCommand);
        },
        getDismissed: () => context.workspaceState.get<string[]>(dismissedWorkspacesStateKey, []),
        setDismissed: async roots => {
            await context.workspaceState.update(dismissedWorkspacesStateKey, [...roots]);
        },
        getPendingFocus: () => context.globalState.get<string>(pendingFocusStateKey),
        setPendingFocus: async root => {
            await context.globalState.update(pendingFocusStateKey, root);
        },
    };

    const controller = new BndWorkspacePromptController(ui);
    void controller.applyPendingFocus();
    void controller.maybePromptForDocument(vscode.window.activeTextEditor?.document);

    context.subscriptions.push(
        vscode.window.onDidChangeActiveTextEditor(editor => {
            void controller.maybePromptForDocument(editor?.document);
        }),
    );

    return controller;
}
