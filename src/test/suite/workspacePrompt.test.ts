import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import {
    BndWorkspacePromptController,
    findEnclosingBndWorkspace,
    isBndFileDocument,
    isWorkspaceLoaded,
    WorkspacePromptChoice,
    WorkspacePromptDocument,
    WorkspacePromptUI,
} from '../../workspacePrompt';

interface FakeUIState {
    folders: vscode.Uri[];
    prompts: { message: string; actions: readonly WorkspacePromptChoice[] }[];
    added: vscode.Uri[];
    opened: vscode.Uri[];
    focused: number;
    dismissed: string[];
    pendingFocus: string | undefined;
    nextChoice: WorkspacePromptChoice;
    addResult: boolean;
}

function createFakeUI(overrides: Partial<FakeUIState> = {}): { ui: WorkspacePromptUI; state: FakeUIState } {
    const state: FakeUIState = {
        folders: [],
        prompts: [],
        added: [],
        opened: [],
        focused: 0,
        dismissed: [],
        pendingFocus: undefined,
        nextChoice: undefined,
        addResult: true,
        ...overrides,
    };
    const ui: WorkspacePromptUI = {
        folders: () => state.folders,
        prompt: async (message, actions) => {
            state.prompts.push({ message, actions });
            return state.nextChoice;
        },
        addFolder: root => {
            if (!state.addResult) return false;
            state.added.push(root);
            state.folders = [...state.folders, root];
            return true;
        },
        openFolder: async root => {
            state.opened.push(root);
        },
        focusBndActivity: async () => {
            state.focused++;
        },
        getDismissed: () => state.dismissed,
        setDismissed: async roots => {
            state.dismissed = [...roots];
        },
        getPendingFocus: () => state.pendingFocus,
        setPendingFocus: async root => {
            state.pendingFocus = root;
        },
    };
    return { ui, state };
}

function docFor(filePath: string, text?: string, languageId = 'bnd'): WorkspacePromptDocument {
    return {
        uri: vscode.Uri.file(filePath),
        languageId,
        getText: () => text ?? fs.readFileSync(filePath, 'utf8'),
    };
}

suite('Workspace Load Prompt', () => {
    let tmpDir: string;

    setup(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bnd-ws-prompt-'));
    });

    teardown(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    function createBndWorkspace(name: string): string {
        const wsRoot = path.join(tmpDir, name);
        fs.mkdirSync(path.join(wsRoot, 'cnf'), { recursive: true });
        fs.writeFileSync(path.join(wsRoot, 'cnf', 'build.bnd'), '# workspace\n');
        return wsRoot;
    }

    test('prompts to add enclosing bnd workspace and switches to bnd activity for non-standalone bnd file', async () => {
        const wsRoot = createBndWorkspace('my-ws');
        const projDir = path.join(wsRoot, 'com.example.app');
        fs.mkdirSync(projDir, { recursive: true });
        const bndFile = path.join(projDir, 'bnd.bnd');
        fs.writeFileSync(bndFile, '-buildpath: osgi.core\n');

        const { ui, state } = createFakeUI({
            folders: [vscode.Uri.file(tmpDir)],
            nextChoice: 'Add to Workspace',
        });
        const controller = new BndWorkspacePromptController(ui);

        const choice = await controller.maybePromptForDocument(docFor(bndFile));
        assert.strictEqual(choice, 'Add to Workspace');
        assert.strictEqual(state.prompts.length, 1);
        assert.ok(state.prompts[0].message.includes('my-ws'));
        assert.strictEqual(state.added.length, 1);
        assert.strictEqual(path.resolve(state.added[0].fsPath), path.resolve(wsRoot));
        assert.strictEqual(state.focused, 1);
    });

    test('prompts to open workspace and defers bnd activity focus until workspace reloads', async () => {
        const wsRoot = createBndWorkspace('open-ws');
        const runFile = path.join(wsRoot, 'app.bndrun');
        fs.writeFileSync(runFile, '-runfw: org.eclipse.osgi\n');

        const { ui, state } = createFakeUI({
            folders: [vscode.Uri.file(tmpDir)],
            nextChoice: 'Open Workspace',
        });
        const controller = new BndWorkspacePromptController(ui);

        const choice = await controller.maybePromptForDocument(docFor(runFile));
        assert.strictEqual(choice, 'Open Workspace');
        assert.strictEqual(state.opened.length, 1);
        assert.strictEqual(path.resolve(state.opened[0].fsPath), path.resolve(wsRoot));
        assert.strictEqual(state.pendingFocus, wsRoot);
        assert.strictEqual(state.focused, 0);

        // Simulate reload with target workspace now open
        state.folders = [vscode.Uri.file(wsRoot)];
        assert.strictEqual(await controller.applyPendingFocus(), true);
        assert.strictEqual(state.focused, 1);
        assert.strictEqual(state.pendingFocus, undefined);

        // Pending focus pointing at a different folder is cleared without focusing
        state.pendingFocus = path.join(tmpDir, 'other-ws');
        assert.strictEqual(await controller.applyPendingFocus(), false);
        assert.strictEqual(state.focused, 1);
        assert.strictEqual(state.pendingFocus, undefined);
    });

    test('does not prompt when bndrun declares -standalone directly', async () => {
        const wsRoot = createBndWorkspace('standalone-direct-ws');
        const runFile = path.join(wsRoot, 'standalone.bndrun');
        fs.writeFileSync(runFile, '-standalone: true\n-runfw: org.eclipse.osgi\n');

        const { ui, state } = createFakeUI({ folders: [vscode.Uri.file(tmpDir)] });
        const controller = new BndWorkspacePromptController(ui);

        await controller.maybePromptForDocument(docFor(runFile));
        assert.strictEqual(state.prompts.length, 0);
    });

    test('does not prompt when bndrun declares -standalone via nested -include using ${.}', async () => {
        const wsRoot = createBndWorkspace('standalone-inc-ws');
        const sharedDir = path.join(wsRoot, 'shared');
        const appDir = path.join(wsRoot, 'app');
        fs.mkdirSync(sharedDir, { recursive: true });
        fs.mkdirSync(appDir, { recursive: true });
        fs.writeFileSync(path.join(sharedDir, 'base.bndrun'), '-standalone: true\n');
        fs.writeFileSync(path.join(appDir, 'common.bndrun'), '-include: ~${.}/../shared/base.bndrun\n');
        const launchFile = path.join(appDir, 'launch.bndrun');
        fs.writeFileSync(launchFile, '-include: ${.}/common.bndrun\n');

        const { ui, state } = createFakeUI({ folders: [vscode.Uri.file(tmpDir)] });
        const controller = new BndWorkspacePromptController(ui);

        await controller.maybePromptForDocument(docFor(launchFile));
        assert.strictEqual(state.prompts.length, 0);
    });

    test('honors unsaved buffer text declaring -standalone', async () => {
        const wsRoot = createBndWorkspace('dirty-standalone-ws');
        const runFile = path.join(wsRoot, 'unsaved.bndrun');
        fs.writeFileSync(runFile, '-runfw: org.eclipse.osgi\n');

        const { ui, state } = createFakeUI({ folders: [vscode.Uri.file(tmpDir)] });
        const controller = new BndWorkspacePromptController(ui);

        await controller.maybePromptForDocument(docFor(runFile, '-standalone: true\n-runfw: org.eclipse.osgi\n'));
        assert.strictEqual(state.prompts.length, 0);
    });

    test('does not prompt when enclosing workspace is already loaded', async () => {
        const wsRoot = createBndWorkspace('loaded-ws');
        const bndFile = path.join(wsRoot, 'bnd.bnd');
        fs.writeFileSync(bndFile, '-buildpath: osgi.core\n');

        const { ui, state } = createFakeUI({ folders: [vscode.Uri.file(wsRoot)] });
        const controller = new BndWorkspacePromptController(ui);

        await controller.maybePromptForDocument(docFor(bndFile));
        assert.strictEqual(state.prompts.length, 0);
        assert.strictEqual(isWorkspaceLoaded(wsRoot, state.folders), true);
    });

    test('does not prompt when no enclosing cnf/build.bnd exists or file is not bnd', async () => {
        const plainDir = path.join(tmpDir, 'plain');
        fs.mkdirSync(plainDir, { recursive: true });
        const bndFile = path.join(plainDir, 'standalone.bnd');
        fs.writeFileSync(bndFile, 'Bundle-Version: 1.0.0\n');

        const wsRoot = createBndWorkspace('non-bnd-file-ws');
        const readme = path.join(wsRoot, 'README.md');
        fs.writeFileSync(readme, '# readme\n');

        const { ui, state } = createFakeUI({ folders: [vscode.Uri.file(tmpDir)] });
        const controller = new BndWorkspacePromptController(ui);

        assert.strictEqual(await findEnclosingBndWorkspace(bndFile), undefined);
        await controller.maybePromptForDocument(docFor(bndFile));
        assert.strictEqual(isBndFileDocument(docFor(readme, '# readme\n', 'markdown')), false);
        await controller.maybePromptForDocument(docFor(readme, '# readme\n', 'markdown'));
        assert.strictEqual(state.prompts.length, 0);
    });

    test('does not nag within session and persists Don\'t Ask Again', async () => {
        const wsRoot = createBndWorkspace('dismiss-ws');
        const bndFile = path.join(wsRoot, 'bnd.bnd');
        fs.writeFileSync(bndFile, '-buildpath: osgi.core\n');

        const { ui, state } = createFakeUI({
            folders: [vscode.Uri.file(tmpDir)],
            nextChoice: undefined,
        });
        const firstSession = new BndWorkspacePromptController(ui);
        await firstSession.maybePromptForDocument(docFor(bndFile));
        await firstSession.maybePromptForDocument(docFor(bndFile));
        assert.strictEqual(state.prompts.length, 1);

        state.nextChoice = "Don't Ask Again";
        const secondSession = new BndWorkspacePromptController(ui);
        await secondSession.maybePromptForDocument(docFor(bndFile));
        assert.strictEqual(state.prompts.length, 2);
        assert.strictEqual(state.dismissed.length, 1);

        const thirdSession = new BndWorkspacePromptController(ui);
        await thirdSession.maybePromptForDocument(docFor(bndFile));
        assert.strictEqual(state.prompts.length, 2);
    });

    test('live LSP hover resolves ${.} and -include files for standalone bndrun without workspace', async function () {
        this.timeout(20000);
        const sharedDir = path.join(tmpDir, 'shared');
        const appDir = path.join(tmpDir, 'app');
        fs.mkdirSync(sharedDir, { recursive: true });
        fs.mkdirSync(appDir, { recursive: true });
        const base = path.join(sharedDir, 'base.bndrun');
        const platform = path.join(sharedDir, 'platform.bndrun');
        const common = path.join(appDir, 'common.bndrun');
        const launch = path.join(appDir, 'launch.bndrun');
        fs.writeFileSync(base, '-standalone: true\n');
        fs.writeFileSync(platform, '-runvm.platform: -XstartOnFirstThread\n');
        fs.writeFileSync(common, '-include: ~${.}/../shared/base.bndrun\n');
        fs.writeFileSync(launch, '-include: ${.}/common.bndrun, ${.}/../shared/platform.bndrun\n');

        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(launch));
        await vscode.window.showTextDocument(doc);

        let hoverText = '';
        for (let attempt = 0; attempt < 20; attempt++) {
            const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
                'vscode.executeHoverProvider',
                doc.uri,
                new vscode.Position(0, 12),
            );
            hoverText = (hovers ?? [])
                .flatMap(h => h.contents)
                .map(c => (typeof c === 'string' ? c : 'value' in c ? c.value : ''))
                .join('\n');
            if (hoverText.includes('Included files') && hoverText.includes('Live Evaluation')) break;
            await new Promise(resolve => setTimeout(resolve, 250));
        }

        assert.ok(hoverText.includes('Live Evaluation'), `Expected Live Evaluation in hover, got:\n${hoverText}`);
        assert.ok(hoverText.includes(common), `Expected resolved common.bndrun in hover, got:\n${hoverText}`);
        assert.ok(hoverText.includes(platform), `Expected resolved platform.bndrun in hover, got:\n${hoverText}`);
        assert.ok(!hoverText.includes('does not exist'), `Did not expect missing file in hover, got:\n${hoverText}`);
    });
});
