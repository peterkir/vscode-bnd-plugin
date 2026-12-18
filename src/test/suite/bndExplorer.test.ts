import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import {
    BndExplorerProvider,
    ExplorerAutoRevealTarget,
    FileNode,
    copyName,
    isExcludedUri,
    revealActiveUri,
    uriForTabInput,
} from '../../bndExplorer';
import {
    buildFilterGlobs,
    buildFilterIndex,
    expandBraces,
    filterExpandLimit,
    filterStatus,
    findFilterMatches,
    isFilterActive,
    searchGlobs,
    splitPatterns,
} from '../../explorerFilter';

const node = (file: string, directory = false): FileNode =>
    ({ uri: vscode.Uri.file(file), name: path.basename(file), directory });

suite('bnd workspace Explorer', () => {
    test('sorts folders first and hides independently configured default names', async () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bnd-explorer-'));
        const provider = new BndExplorerProvider();
        try {
            fs.mkdirSync(path.join(directory, '.git'));
            fs.mkdirSync(path.join(directory, 'node_modules'));
            fs.mkdirSync(path.join(directory, 'src'));
            fs.writeFileSync(path.join(directory, 'bnd.bnd'), '');
            const root = { uri: vscode.Uri.file(directory), name: 'sample', directory: true, root: true };
            const children = await provider.getChildren(root);
            assert.deepStrictEqual(children.map(node => node.name), ['src', 'bnd.bnd']);
            const folder = provider.getTreeItem(children[0]);
            const file = provider.getTreeItem(children[1]);
            assert.strictEqual(folder.collapsibleState, vscode.TreeItemCollapsibleState.Collapsed);
            assert.strictEqual(file.command?.command, 'vscode.open');
            assert.strictEqual(file.resourceUri?.fsPath, vscode.Uri.file(path.join(directory, 'bnd.bnd')).fsPath);
            assert.deepStrictEqual(await provider.getChildren(children[1]), []);
            assert.strictEqual(provider.getParent(root), undefined);
            const transfer = new vscode.DataTransfer();
            provider.handleDrag([children[1]], transfer);
            assert.strictEqual(await transfer.get('text/uri-list')?.asString(), children[1].uri.toString());
        } finally {
            provider.dispose();
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    test('tags run files with the capabilities that enable their menu entries', () => {
        const capable = vscode.Uri.file(path.join(os.tmpdir(), 'p', 'launch.bndrun'));
        const provider = new BndExplorerProvider(async () => [],
            (capability, uri) => uri.toString() === capable.toString() && capability !== 'test');
        try {
            const tags = (file: string) => String(provider.getTreeItem(node(file)).contextValue);
            assert.match(tags(capable.fsPath), /\bresolve\b/);
            assert.match(tags(capable.fsPath), /\brunnable\b/);
            assert.doesNotMatch(tags(capable.fsPath), /\btestable\b/);
            const plain = tags(path.join(os.tmpdir(), 'p', 'bnd.bnd'));
            assert.match(plain, /\blaunch\b/);
            assert.doesNotMatch(plain, /\b(resolve|runnable|testable)\b/);
        } finally {
            provider.dispose();
        }
    });

    test('returns an empty tree for deleted directories instead of throwing', async () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bnd-explorer-deleted-'));
        const provider = new BndExplorerProvider();
        try {
            fs.writeFileSync(path.join(directory, 'bnd.bnd'), '');
            const root = node(directory, true);
            assert.strictEqual((await provider.getChildren(root)).length, 1);
            fs.rmSync(directory, { recursive: true });
            assert.deepStrictEqual(await provider.getChildren(root), []);
        } finally {
            provider.dispose();
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    test('replaces non-bnd workspace folders with wizard welcome content', async () => {
        const provider = new BndExplorerProvider(async () => []);
        try {
            assert.deepStrictEqual(await provider.getChildren(), []);
            const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../package.json'), 'utf8'));
            const welcome = manifest.contributes.viewsWelcome.find((entry: { view: string }) => entry.view === 'bnd.explorer');
            assert.ok(welcome.when.includes('bnd.explorer.hasBndWorkspace == false'));
            assert.strictEqual((welcome.contents.match(/command:bnd\.wizard\./g) ?? []).length, 3);
        } finally {
            provider.dispose();
        }
    });

    test('contributes its file tree before Repositories', () => {
        const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../package.json'), 'utf8'));
        assert.deepStrictEqual(manifest.contributes.views.bnd.map((view: { id: string }) => view.id),
            ['bnd.explorer.filter', 'bnd.explorer', 'bnd.repositories.search', 'bnd.repositories']);
        assert.deepStrictEqual(manifest.contributes.configuration.properties['bnd.explorer.exclude'].default,
            ['.git', 'node_modules']);
    });

    test('matches file menus against the selected tree item without editor resource keys', () => {
        const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../package.json'), 'utf8'));
        const menus = manifest.contributes.menus['view/item/context']
            .filter((item: { when: string }) => item.when.startsWith('view == bnd.explorer'));
        const provider = new BndExplorerProvider(undefined, (_capability, uri) => /\.bndrun$|[\\/]bnd\.bnd$/.test(uri.fsPath));
        const cases: [string, boolean, string[]][] = [
            ['app.bndrun', false, ['launch', 'runnable', 'testable', 'effective']],
            ['bnd.bnd', false, ['launch', 'runnable', 'testable', 'effective', 'resolution', 'buildable']],
            ['other.bnd', false, ['effective', 'resolution', 'buildable']],
            ['bundle.JAR', false, ['jar', 'resolution']],
            ['notes.txt', false, []],
            ['app.bndrun', true, []],
            ['bnd.bnd', true, []],
        ];
        const tools: Record<string, string> = {
            'bnd.launch.run': 'runnable', 'bnd.launch.debug': 'runnable', 'bnd.lsp.export': 'runnable',
            'bnd.launch.runTests': 'testable', 'bnd.launch.debugTests': 'testable',
            'bnd.showEffective': 'effective', 'bnd.showEffectiveToSide': 'effective',
            'bnd.jar.open': 'jar', 'bnd.resolution.add': 'resolution',
        };
        try {
            for (const menu of menus) assert.ok(!/resourceExtname|resourceFilename/.test(menu.when), menu.command);
            for (const [filename, directory, expected] of cases) {
                const item = provider.getTreeItem(node(path.join(os.tmpdir(), filename), directory));
                for (const [command, capability] of Object.entries(tools)) {
                    const menu = menus.find((entry: { command: string }) => entry.command === command);
                    assert.ok(menu, command);
                    const pattern = /^view == bnd\.explorer && viewItem =~ \/(.+)\/$/.exec(menu.when);
                    assert.ok(pattern, menu.when);
                    assert.strictEqual(new RegExp(pattern[1]).test(item.contextValue!), expected.includes(capability),
                        `${filename} (${directory ? 'folder' : 'file'}): ${command}`);
                }
                for (const command of ['openToSide', 'openWith', 'selectForCompare', 'compareWithSelected', 'compareSelected']) {
                    const menu = menus.find((entry: { command: string }) => entry.command === `bnd.explorer.${command}`);
                    const pattern = /viewItem =~ \/(.+?)\//.exec(menu.when);
                    assert.ok(pattern, menu.when);
                    assert.strictEqual(new RegExp(pattern[1]).test(item.contextValue!), !directory, `${filename}: ${command}`);
                }
            }
        } finally {
            provider.dispose();
        }
    });

    test('offers build and clean on folders and .bnd files only', () => {
        const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../package.json'), 'utf8'));
        const menus = manifest.contributes.menus['view/item/context'];
        const provider = new BndExplorerProvider();
        try {
            for (const command of ['bnd.lsp.buildProject', 'bnd.lsp.cleanProject']) {
                const menu = menus.find((entry: { command: string; when: string }) =>
                    entry.command === command && entry.when.startsWith('view == bnd.explorer'));
                assert.ok(menu, command);
                const pattern = /viewItem =~ \/(.+)\/$/.exec(menu.when);
                assert.ok(pattern, menu.when);
                const offered = (filename: string, directory: boolean, root = false): boolean => {
                    const base = node(path.join(os.tmpdir(), filename), directory);
                    return new RegExp(pattern[1]).test(provider.getTreeItem({ ...base, root }).contextValue!);
                };
                assert.ok(offered('project', true), `${command}: folder`);
                assert.ok(offered('workspace', true, true), `${command}: workspace root`);
                assert.ok(offered('bnd.bnd', false), `${command}: bnd.bnd`);
                assert.ok(offered('other.bnd', false), `${command}: other.bnd`);
                assert.ok(!offered('app.bndrun', false), `${command}: bndrun`);
                assert.ok(!offered('bundle.jar', false), `${command}: jar`);
                assert.ok(!offered('notes.txt', false), `${command}: text file`);
            }
        } finally {
            provider.dispose();
        }
    });

    test('copies dropped files with unique names and moves tree items between folders', async () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bnd-explorer-drop-'));
        const provider = new BndExplorerProvider();
        try {
            const target = path.join(directory, 'target');
            const other = path.join(directory, 'other');
            fs.mkdirSync(target);
            fs.mkdirSync(other);
            fs.writeFileSync(path.join(target, 'a.txt'), 'existing');
            fs.writeFileSync(path.join(directory, 'a.txt'), 'dropped');

            const external = new vscode.DataTransfer();
            external.set('text/uri-list', new vscode.DataTransferItem(
                `# comment\r\n${vscode.Uri.file(path.join(directory, 'a.txt')).toString()}\r\n\r\n`));
            await provider.handleDrop(node(path.join(target, 'a.txt')), external);
            assert.strictEqual(fs.readFileSync(path.join(target, 'a copy.txt'), 'utf8'), 'dropped');
            assert.strictEqual(fs.readFileSync(path.join(target, 'a.txt'), 'utf8'), 'existing');
            await provider.handleDrop(node(target, true), external);
            assert.ok(fs.existsSync(path.join(target, 'a copy 2.txt')));

            fs.writeFileSync(path.join(directory, 'moved.txt'), 'm');
            const internal = new vscode.DataTransfer();
            internal.set('application/vnd.code.tree.bnd.explorer',
                new vscode.DataTransferItem([node(path.join(directory, 'moved.txt'))]));
            await provider.handleDrop(node(other, true), internal);
            assert.ok(fs.existsSync(path.join(other, 'moved.txt')));
            assert.ok(!fs.existsSync(path.join(directory, 'moved.txt')));

            const into = new vscode.DataTransfer();
            into.set('application/vnd.code.tree.bnd.explorer', new vscode.DataTransferItem([node(target, true)]));
            await provider.handleDrop(node(path.join(target, 'a.txt')), into);
            assert.ok(fs.existsSync(target), 'a folder cannot be moved into itself');

            await provider.handleDrop(undefined, new vscode.DataTransfer());
        } finally {
            provider.dispose();
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    test('refreshes through the registered command', async () => {
        await vscode.extensions.getExtension('klibio.bnd')!.activate();
        await vscode.commands.executeCommand('bnd.explorer.refresh');
    });

    test('contributes the workspace reload button to the explorer title bar', async () => {
        const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../package.json'), 'utf8'));
        const entry = manifest.contributes.menus['view/title'].find((item: { command: string }) => item.command === 'bnd.explorer.reloadWorkspace');
        assert.strictEqual(entry?.when, 'view == bnd.explorer');
        assert.ok(String(entry.group).startsWith('navigation'));
        await vscode.extensions.getExtension('klibio.bnd')!.activate();
        assert.ok((await vscode.commands.getCommands(true)).includes('bnd.explorer.reloadWorkspace'));
    });

    test('translates filter patterns like the Search view', () => {
        assert.deepStrictEqual(splitPatterns(' epp*/** , *.{bnd,bndrun},, '), ['epp*/**', '*.{bnd,bndrun}']);
        assert.deepStrictEqual(expandBraces('a/{b,c{d,e}}/f'), ['a/b/f', 'a/cd/f', 'a/ce/f']);
        assert.deepStrictEqual(expandBraces('a{b'), ['a{b']);
        assert.deepStrictEqual(searchGlobs('epp*/**'), ['**/epp*/**']);
        assert.deepStrictEqual(searchGlobs('*.java'), ['**/*.java', '**/*.java/**']);
        assert.deepStrictEqual(searchGlobs('./cnf/'), ['cnf', 'cnf/**']);
        assert.deepStrictEqual(searchGlobs('.\\cnf\\ext'), ['cnf/ext', 'cnf/ext/**']);
        assert.deepStrictEqual(searchGlobs('**/gen'), ['**/gen', '**/gen/**']);
        assert.deepStrictEqual(searchGlobs('./'), ['**']);
        assert.deepStrictEqual(searchGlobs('*.{bnd,bndrun}'), ['**/*.bnd', '**/*.bnd/**', '**/*.bndrun', '**/*.bndrun/**']);

        assert.ok(!isFilterActive({ include: ' , ', exclude: '', useExcludeSettings: true }));
        assert.ok(isFilterActive({ include: '', exclude: '*.java', useExcludeSettings: true }));
        const settings = { files: { '**/.git': true, out: true, hidden: false }, search: { '**/bin': true }, names: ['node_modules'] };
        assert.deepStrictEqual(buildFilterGlobs({ include: 'epp*/**', exclude: '*.java', useExcludeSettings: true }, settings), {
            include: '**/epp*/**',
            exclude: '{**/*.java,**/*.java/**,**/node_modules,**/node_modules/**,**/.git,**/.git/**,out,out/**,**/bin,**/bin/**}',
        });
        assert.deepStrictEqual(buildFilterGlobs({ include: '', exclude: '', useExcludeSettings: false }, { ...settings, names: [] }),
            { include: '**/*', exclude: null });
        assert.deepStrictEqual(buildFilterGlobs({ include: 'a, b', exclude: '', useExcludeSettings: false }, { names: ['.git'] }), {
            include: '{**/a,**/a/**,**/b,**/b/**}', exclude: '{**/.git,**/.git/**}',
        });
    });

    test('shows only matching files and their folders while filtered', async () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bnd-explorer-filter-'));
        const provider = new BndExplorerProvider(async () => [vscode.Uri.file(directory)]);
        try {
            const workspace = vscode.Uri.file(directory);
            const folder: vscode.WorkspaceFolder = { uri: workspace, name: 'ws', index: 0 };
            const file = (...parts: string[]) => vscode.Uri.joinPath(workspace, ...parts);
            fs.mkdirSync(path.join(directory, 'epp.2026-12'));
            fs.writeFileSync(path.join(directory, 'epp.2026-12', 'java.bndrun'), '');
            fs.writeFileSync(path.join(directory, 'other.txt'), '');
            const index = buildFilterIndex([
                file('epp.2026-12', 'java.bndrun'), file('epp.2026-12', 'bnd.bnd'), file('epp.2026-12', 'sub', 'a.bnd'),
                file('epp.common', 'b.bnd'), vscode.Uri.file(path.join(os.tmpdir(), 'outside.bnd')),
            ], [folder]);
            assert.strictEqual(index.fileCount, 4);
            assert.deepStrictEqual([...index.dirs].sort(), [
                workspace.toString(), file('epp.2026-12').toString(), file('epp.2026-12', 'sub').toString(), file('epp.common').toString(),
            ].sort());

            const root: FileNode = { uri: workspace, name: 'ws', directory: true, root: true };
            const plainId = provider.getTreeItem(node(path.join(directory, 'epp.2026-12'), true)).id;
            provider.setFilter(index, true);
            assert.ok(provider.filtered);
            const children = await provider.getChildren(root);
            assert.deepStrictEqual(children.map(child => child.name), ['epp.2026-12', 'epp.common']);
            assert.deepStrictEqual((await provider.getChildren(children[0])).map(child => child.name), ['sub', 'bnd.bnd', 'java.bndrun']);
            const folderItem = provider.getTreeItem(children[0]);
            assert.strictEqual(folderItem.collapsibleState, vscode.TreeItemCollapsibleState.Expanded);
            assert.notStrictEqual(folderItem.id, plainId, 'a new filter discards the remembered expansion state');
            provider.setFilter(index);
            assert.strictEqual(provider.getTreeItem(children[0]).id, folderItem.id, 'refreshing the same filter keeps the state');

            provider.setFilter({ ...index, fileCount: filterExpandLimit + 1 }, true);
            assert.strictEqual(provider.getTreeItem(children[0]).collapsibleState, vscode.TreeItemCollapsibleState.Collapsed);

            provider.setFilter(buildFilterIndex([], [folder]), true);
            assert.deepStrictEqual(await provider.getChildren(), []);

            provider.setFilter(undefined);
            assert.ok(!provider.filtered);
            assert.deepStrictEqual((await provider.getChildren(root)).map(child => child.name), ['epp.2026-12', 'other.txt']);
            assert.strictEqual(provider.getTreeItem(children[0]).id, plainId);
        } finally {
            provider.dispose();
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    test('reports filter results in the filter header', () => {
        const index = (fileCount: number, limited = false) => ({ dirs: new Set<string>(), children: new Map(), fileCount, limited });
        assert.strictEqual(filterStatus(undefined, false), 'Type patterns to filter the tree.');
        assert.strictEqual(filterStatus(index(0), true), 'No files match the filter.');
        assert.strictEqual(filterStatus(index(1), true), '1 matching file');
        assert.strictEqual(filterStatus(index(16), true), '16 matching files');
        assert.match(filterStatus(index(10, true), true), /first 10 matching files/);
    });

    test('finds filter matches with workspace-relative include and exclude patterns', async function () {
        const folder = vscode.workspace.workspaceFolders?.find(candidate =>
            fs.existsSync(path.join(candidate.uri.fsPath, 'src', 'explorerFilter.ts')));
        if (!folder) this.skip();
        const spec = { include: './src/explorerFilter.ts, ./src/bndExplorer.ts', exclude: '', useExcludeSettings: true };
        const found = await findFilterMatches(spec);
        assert.deepStrictEqual(found.files.map(uri => path.basename(uri.fsPath)).sort(), ['bndExplorer.ts', 'explorerFilter.ts']);
        assert.strictEqual(found.limited, false);
        assert.deepStrictEqual((await findFilterMatches({ ...spec, exclude: 'bndExplorer*' })).files.map(uri => path.basename(uri.fsPath)),
            ['explorerFilter.ts']);
        const limited = await findFilterMatches({ ...spec, include: './src/*.ts' }, 1);
        assert.strictEqual(limited.files.length, 1);
        assert.strictEqual(limited.limited, true);
    });

    test('toggles the Search-style filter header from the explorer title bar', async () => {
        const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../package.json'), 'utf8'));
        const view = manifest.contributes.views.bnd.find((entry: { id: string }) => entry.id === 'bnd.explorer.filter');
        assert.strictEqual(view.type, 'webview');
        assert.strictEqual(view.when, 'bnd.explorer.filterEnabled');
        const explorer = manifest.contributes.views.bnd.find((entry: { id: string }) => entry.id === 'bnd.explorer');
        assert.ok(view.initialSize < (explorer.initialSize ?? 10), 'the filter header opens compact above the tree');
        const title = manifest.contributes.menus['view/title'];
        const show = title.find((item: { command: string }) => item.command === 'bnd.explorer.showFilter');
        const hide = title.find((item: { command: string }) => item.command === 'bnd.explorer.hideFilter');
        assert.strictEqual(show.when, 'view == bnd.explorer && !bnd.explorer.filterEnabled');
        assert.strictEqual(hide.when, 'view == bnd.explorer && bnd.explorer.filterEnabled');
        assert.strictEqual(show.group, hide.group);
        await vscode.extensions.getExtension('klibio.bnd')!.activate();
        const commands = await vscode.commands.getCommands(true);
        assert.ok(commands.includes('bnd.explorer.showFilter') && commands.includes('bnd.explorer.hideFilter'));
        await vscode.commands.executeCommand('bnd.explorer.showFilter');
        await vscode.commands.executeCommand('bnd.explorer.hideFilter');
    });

    test('names copies like the built-in Explorer', () => {
        assert.strictEqual(copyName('a.txt', 1), 'a copy.txt');
        assert.strictEqual(copyName('a.txt', 2), 'a copy 2.txt');
        assert.strictEqual(copyName('folder', 1), 'folder copy');
        assert.strictEqual(copyName('.gitignore', 1), '.gitignore copy');
    });

    test('offers the built-in Explorer context menu groups', () => {
        const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../package.json'), 'utf8'));
        const commands = manifest.contributes.menus['view/item/context']
            .filter((item: { when: string }) => item.when.startsWith('view == bnd.explorer'))
            .map((item: { command: string }) => item.command);
        for (const command of ['newFile', 'newFolder', 'openPreview', 'openToSide', 'openWith', 'revealInOS', 'openInTerminal',
            'findInFolder', 'cut', 'copy', 'paste', 'copyPath', 'copyRelativePath', 'rename', 'delete',
            'selectForCompare', 'compareWithSelected', 'compareSelected']) {
            assert.ok(commands.includes(`bnd.explorer.${command}`), command);
        }
        const keys = manifest.contributes.keybindings.filter((binding: { when: string }) => binding.when.includes('focusedView == bnd.explorer'));
        assert.ok(keys.some((binding: { command: string; key: string }) => binding.command === 'bnd.explorer.rename' && binding.key === 'f2'));
    });

    test('copies, pastes, renames and deletes files like the built-in Explorer', async () => {
        await vscode.extensions.getExtension('klibio.bnd')!.activate();
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bnd-explorer-actions-'));
        const window = vscode.window as unknown as Record<string, unknown>;
        const originals = { showInputBox: window.showInputBox, showWarningMessage: window.showWarningMessage };
        try {
            const file = path.join(directory, 'a.txt');
            fs.writeFileSync(file, 'content');
            fs.mkdirSync(path.join(directory, 'sub'));
            await vscode.commands.executeCommand('bnd.explorer.copy', node(file));
            await vscode.commands.executeCommand('bnd.explorer.paste', node(path.join(directory, 'sub'), true));
            await vscode.commands.executeCommand('bnd.explorer.paste', node(directory, true));
            assert.strictEqual(fs.readFileSync(path.join(directory, 'sub', 'a.txt'), 'utf8'), 'content');
            assert.strictEqual(fs.readFileSync(path.join(directory, 'a copy.txt'), 'utf8'), 'content');

            window.showInputBox = async () => 'b.txt';
            await vscode.commands.executeCommand('bnd.explorer.rename', node(file));
            assert.ok(!fs.existsSync(file) && fs.existsSync(path.join(directory, 'b.txt')));

            await vscode.commands.executeCommand('bnd.explorer.cut', node(path.join(directory, 'b.txt')));
            await vscode.commands.executeCommand('bnd.explorer.paste', node(path.join(directory, 'sub'), true));
            assert.ok(!fs.existsSync(path.join(directory, 'b.txt')) && fs.existsSync(path.join(directory, 'sub', 'b.txt')));

            window.showWarningMessage = async (...args: unknown[]) => args[args.length - 1];
            await vscode.commands.executeCommand('bnd.explorer.delete', node(path.join(directory, 'sub'), true));
            assert.ok(!fs.existsSync(path.join(directory, 'sub')));
        } finally {
            Object.assign(window, originals);
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    test('reveals opened workspace files in bnd Explorer when visible without stealing editor focus', async () => {
        const wsUri = vscode.Uri.file('/workspace/sample');
        const folder: vscode.WorkspaceFolder = { uri: wsUri, name: 'sample', index: 0 };
        const fileUri = vscode.Uri.joinPath(wsUri, 'sub', 'app.bndrun');
        const excludedUri = vscode.Uri.joinPath(wsUri, 'node_modules', 'pkg', 'index.js');
        const outsideUri = vscode.Uri.file('/other/file.bnd');
        const getFolder = (uri: vscode.Uri) => uri.path.startsWith(wsUri.path) ? folder : undefined;
        const excluded = () => ['.git', 'node_modules'];

        const revealed: Array<{ element: FileNode; options?: { select?: boolean; focus?: boolean } }> = [];
        let visible = true;
        let selection: FileNode[] = [];
        let failReveal = false;
        const view: ExplorerAutoRevealTarget = {
            get visible() { return visible; },
            get selection() { return selection; },
            async reveal(element, options) {
                if (failReveal) throw new Error('missing');
                revealed.push({ element, options });
            },
        };

        assert.strictEqual(await revealActiveUri(view, fileUri, getFolder, () => true, excluded), true);
        assert.strictEqual(revealed.length, 1);
        assert.strictEqual(revealed[0].element.uri.toString(), fileUri.toString());
        assert.deepStrictEqual(revealed[0].options, { select: true, focus: false });

        // Skips when already the sole selected node
        selection = [revealed[0].element];
        assert.strictEqual(await revealActiveUri(view, fileUri, getFolder, () => true, excluded), false);
        selection = [];

        // Skips when view is hidden (user is not in bnd perspective)
        visible = false;
        assert.strictEqual(await revealActiveUri(view, fileUri, getFolder, () => true, excluded), false);
        visible = true;

        // Skips when explorer.autoReveal is disabled, outside workspace, root folder, excluded, or missing
        assert.strictEqual(await revealActiveUri(view, fileUri, getFolder, () => false, excluded), false);
        assert.strictEqual(await revealActiveUri(view, outsideUri, getFolder, () => true, excluded), false);
        assert.strictEqual(await revealActiveUri(view, wsUri, getFolder, () => true, excluded), false);
        assert.strictEqual(await revealActiveUri(view, excludedUri, getFolder, () => true, excluded), false);
        assert.strictEqual(await revealActiveUri(view, undefined, getFolder, () => true, excluded), false);

        // Swallows reveal failures cleanly
        failReveal = true;
        assert.strictEqual(await revealActiveUri(view, fileUri, getFolder, () => true, excluded), false);

        assert.strictEqual(isExcludedUri(excludedUri, folder, new Set(['node_modules'])), true);
        assert.strictEqual(isExcludedUri(fileUri, folder, new Set(['node_modules'])), false);
        assert.strictEqual(uriForTabInput({ uri: fileUri })?.toString(), fileUri.toString());
        assert.strictEqual(uriForTabInput({ modified: fileUri })?.toString(), fileUri.toString());
        assert.strictEqual(uriForTabInput(null), undefined);
        assert.strictEqual(uriForTabInput({}), undefined);
    });
});