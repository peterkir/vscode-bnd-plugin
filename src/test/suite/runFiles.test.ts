import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { declaresRunRequires, RunFiles, scanRunFile, TextReader } from '../../runFiles';
import { resolveResultMessage } from '../../extension';

const key = (file: string) => (process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file));

suite('Run file capabilities', () => {
    test('detects -runrequires and merged -runrequires.* keys, not comments or continued values', () => {
        assert.ok(declaresRunRequires("-runrequires: osgi.identity;filter:='(osgi.identity=a)'"));
        assert.ok(declaresRunRequires('Bundle-Version: 1\n  -runrequires.extra = \\\n\tbnd.identity;id=b\n'));
        assert.ok(declaresRunRequires('-runrequires+: x'));
        assert.ok(!declaresRunRequires('-runrequiresfoo: not the key'));
        assert.ok(!declaresRunRequires('# -runrequires: commented\n! -runrequires: too\n-runbundles: a'));
        assert.ok(!declaresRunRequires('-runproperties: a=1,\\\n -runrequires=not a key\n'));
        assert.ok(declaresRunRequires('-runproperties: a=\\\\\n-runrequires: escaped backslash ends the value\n'));
    });

    test('follows -include chains with ${.} and ${workspace}, prefixes and cycles', async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bnd-resolvable-'));
        try {
            fs.mkdirSync(path.join(root, 'cnf', 'includes'), { recursive: true });
            fs.writeFileSync(path.join(root, 'cnf', 'build.bnd'), '');
            fs.writeFileSync(path.join(root, 'cnf', 'includes', 'requires.bnd'), '-runrequires.base: bnd.identity;id=a\n-testpath: junit\n');
            const project = path.join(root, 'p');
            fs.mkdirSync(project);
            fs.writeFileSync(path.join(project, 'run.bnd'), '-include: ~-${workspace}/cnf/includes/requires.bnd\n');
            const bnd = path.join(project, 'bnd.bnd');
            fs.writeFileSync(bnd, '-include: missing.bnd, ${.}/run.bnd\n');
            const direct = await scanRunFile(bnd);
            assert.deepStrictEqual(direct.flags, { resolve: true, run: false, test: true });
            assert.ok(direct.files.includes(key(path.join(root, 'cnf', 'includes', 'requires.bnd'))), JSON.stringify(direct.files));

            fs.writeFileSync(path.join(project, 'a.bndrun'), '-include: b.bnd\n-runfw: x\n');
            fs.writeFileSync(path.join(project, 'b.bnd'), '-include: a.bndrun\n');
            const cycle = await scanRunFile(path.join(project, 'a.bndrun'));
            assert.deepStrictEqual(cycle.flags, { resolve: false, run: true, test: false });
            assert.deepStrictEqual(cycle.files.sort(), [key(path.join(project, 'a.bndrun')), key(path.join(project, 'b.bnd'))].sort());
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    test('a bnd.bnd runs with -runfw or -runbundles and a .bndrun always runs', async () => {
        const read = (text: string): TextReader => async () => text;
        assert.strictEqual((await scanRunFile('/p/bnd.bnd', read('Bundle-Version: 1'))).flags.run, false);
        assert.strictEqual((await scanRunFile('/p/bnd.bnd', read('-runbundles: a'))).flags.run, true);
        assert.strictEqual((await scanRunFile('/p/bnd.bnd', read('-runfw: x'))).flags.run, true);
        assert.strictEqual((await scanRunFile('/p/empty.bndrun', read(''))).flags.run, true);
    });

    test('publishes capabilities and updates them when an included file changes', async () => {
        const dir = path.resolve(os.tmpdir(), 'bnd-resolvable-tracker');
        const files = new Map<string, string>([
            [key(path.join(dir, 'launch.bndrun')), '-runrequires: a\n'],
            [key(path.join(dir, 'p', 'bnd.bnd')), '-include: ../shared.bnd\n'],
            [key(path.join(dir, 'shared.bnd')), '-runfw: x\n'],
            [key(path.join(dir, 'other.bnd')), '-runrequires: ignored, not a launch file\n'],
        ]);
        const read: TextReader = async file => files.get(key(file));
        const published: Array<[string, string[]]> = [];
        const uri = (...segments: string[]) => vscode.Uri.file(path.join(dir, ...segments));
        const tracker = new RunFiles(async () => [uri('launch.bndrun'), uri('p', 'bnd.bnd'), uri('other.bnd')], read,
            (name, paths) => published.push([name, Object.keys(paths).sort()]));
        let changes = 0;
        tracker.onDidChange(() => changes++);
        try {
            await tracker.refresh();
            assert.deepStrictEqual(published, [
                ['bnd.resolvableFiles', [uri('launch.bndrun').fsPath]],
                ['bnd.runnableFiles', [uri('launch.bndrun').fsPath, uri('p', 'bnd.bnd').fsPath].sort()],
            ]);
            assert.ok(tracker.can('resolve', uri('launch.bndrun')));
            assert.ok(tracker.can('run', uri('p', 'bnd.bnd')));
            assert.ok(!tracker.can('resolve', uri('p', 'bnd.bnd')));
            assert.ok(!tracker.can('test', uri('launch.bndrun')));
            assert.ok(!tracker.can('run', uri('other.bnd')));
            assert.ok(tracker.affects(uri('shared.bnd')));
            assert.ok(!tracker.affects(uri('unrelated.bnd')));

            files.set(key(path.join(dir, 'shared.bnd')), '-runrequires.shared: b\n-testpath: junit\n');
            await tracker.update(uri('shared.bnd'));
            assert.ok(tracker.can('resolve', uri('p', 'bnd.bnd')));
            assert.ok(tracker.can('test', uri('p', 'bnd.bnd')));
            assert.ok(!tracker.can('run', uri('p', 'bnd.bnd')));
            assert.deepStrictEqual(published.slice(2).map(([name]) => name).sort(),
                ['bnd.resolvableFiles', 'bnd.runnableFiles', 'bnd.testableFiles']);

            const count = published.length;
            await tracker.update(uri('shared.bnd'));
            await tracker.refresh();
            assert.strictEqual(published.length, count, 'unchanged results are not published again');
            assert.strictEqual(changes, 2);

            const removed = new RunFiles(async () => [uri('launch.bndrun')], read, () => undefined);
            await removed.refresh();
            assert.ok(!removed.can('resolve', uri('p', 'bnd.bnd')));
            removed.dispose();
        } finally {
            tracker.dispose();
        }
    });

    test('summarizes resolve replies and reports failures', () => {
        assert.strictEqual(resolveResultMessage('launch.bndrun', { success: true, changed: true, written: true }),
            'bnd resolved launch.bndrun: -runbundles updated.');
        assert.strictEqual(resolveResultMessage('bnd.bnd', { success: true, changed: false, written: false }),
            'bnd resolved bnd.bnd: -runbundles unchanged.');
        assert.throws(() => resolveResultMessage('bnd.bnd', { success: false, error: 'Unable to resolve' }), /Unable to resolve/);
        assert.throws(() => resolveResultMessage('bnd.bnd', { success: false }), /could not be resolved/);
    });
});
