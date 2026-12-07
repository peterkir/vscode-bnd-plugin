import * as assert from 'assert';
import * as cp from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

suite('Bundled JAR provenance', () => {
    test('bundled JARs match server/bundled-jars.json', () => {
        const repoRoot = path.resolve(__dirname, '..', '..', '..', '..');
        // process.execPath is the Electron host; run it as plain Node.
        const result = cp.spawnSync(process.execPath, [path.join(repoRoot, 'scripts', 'bundledJars.mjs'), 'verify'], {
            cwd: repoRoot,
            encoding: 'utf8',
            env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        });
        assert.strictEqual(result.status, 0, `${result.stdout}${result.stderr}`);
    });

    test('lock file pins the release channel and the snapshot channel', () => {
        const repoRoot = path.resolve(__dirname, '..', '..', '..', '..');
        const lock = JSON.parse(fs.readFileSync(path.join(repoRoot, 'server', 'bundled-jars.json'), 'utf8'));
        for (const entry of [lock, lock.snapshot]) {
            assert.ok(entry?.jars?.['biz.aQute.bnd.lsp.jar'] && entry.jars['jdtls/org.bndtools.jdtls.adapter.jar']);
        }
        assert.ok(fs.existsSync(path.join(repoRoot, 'server', 'snapshot', 'biz.aQute.bnd.lsp.jar')));
        assert.ok(fs.existsSync(path.join(repoRoot, 'server', 'snapshot', 'jdtls', 'org.bndtools.jdtls.adapter.jar')));
    });
});
