import * as assert from 'assert';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import * as vscode from 'vscode';
import { samePath } from './interaction';
import {
    DocumentSymbol as ProtocolDocumentSymbol,
    Executable,
    LanguageClient,
    LanguageClientOptions,
    ServerOptions,
} from 'vscode-languageclient/node';
import {
    buildServerJvmArgs,
    copyCustomServerJar,
    defaultXmlEntityLimitJvmArgs,
    executeServerCommand,
    inspectJavaExecutable,
    normalizePath,
    resolveServerCwd,
} from '../../extension';
import { effectiveCommand, parseEffectiveResult } from '../../effectiveProperties';
import { launchDisposeCommand } from '../../bndLaunch';

suite('Java runtime inspection', () => {
    test('launches a custom server JAR from a copy so the build output stays writable', () => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bnd-jar-copy-'));
        const source = path.join(tmp, 'generated', 'biz.aQute.bnd.lsp.jar');
        fs.mkdirSync(path.dirname(source), { recursive: true });
        fs.writeFileSync(source, 'v1');
        const context = { globalStorageUri: vscode.Uri.file(path.join(tmp, 'storage')) } as vscode.ExtensionContext;

        try {
            const first = copyCustomServerJar(context, source);
            assert.notStrictEqual(path.resolve(first), path.resolve(source));
            assert.strictEqual(fs.readFileSync(first, 'utf8'), 'v1');
            assert.strictEqual(copyCustomServerJar(context, source), first);

            fs.writeFileSync(source, 'v2-rebuilt');
            fs.utimesSync(source, new Date(), new Date(Date.now() + 5000));
            const second = copyCustomServerJar(context, source);
            assert.notStrictEqual(second, first);
            assert.strictEqual(fs.readFileSync(second, 'utf8'), 'v2-rebuilt');
        } finally {
            fs.rmSync(tmp, { recursive: true, force: true });
        }
    });
    test('prepends default XML entity limit JVM args unless overridden by user', () => {
        assert.deepStrictEqual(buildServerJvmArgs([]), [...defaultXmlEntityLimitJvmArgs]);
        assert.deepStrictEqual(buildServerJvmArgs(['-Xmx2g']), [...defaultXmlEntityLimitJvmArgs, '-Xmx2g']);
        assert.deepStrictEqual(
            buildServerJvmArgs(['-Xmx2g', '-Djdk.xml.maxGeneralEntitySizeLimit=500000']),
            [
                '-Djdk.xml.totalEntitySizeLimit=0',
                '-Djdk.xml.entityExpansionLimit=0',
                '-Xmx2g',
                '-Djdk.xml.maxGeneralEntitySizeLimit=500000',
            ]
        );
    });

    test('resolves Java server working directory to first existing local workspace folder or writable fallback', () => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bnd-server-cwd-'));
        const existingDir = path.join(tmp, 'ws');
        const missingDir = path.join(tmp, 'missing');
        const filePath = path.join(tmp, 'file.txt');
        const fallbackDir = path.join(tmp, 'storage', 'global');
        fs.mkdirSync(existingDir, { recursive: true });
        fs.writeFileSync(filePath, 'not a dir');

        try {
            const folders: vscode.WorkspaceFolder[] = [
                { uri: vscode.Uri.parse('untitled:virtual'), name: 'virtual', index: 0 },
                { uri: vscode.Uri.file(missingDir), name: 'missing', index: 1 },
                { uri: vscode.Uri.file(filePath), name: 'file', index: 2 },
                { uri: vscode.Uri.file(existingDir), name: 'ws', index: 3 },
            ];
            assert.ok(samePath(resolveServerCwd(folders, fallbackDir), existingDir));
            assert.strictEqual(fs.existsSync(fallbackDir), false);

            assert.strictEqual(resolveServerCwd([], fallbackDir), fallbackDir);
            assert.strictEqual(fs.statSync(fallbackDir).isDirectory(), true);

            assert.strictEqual(resolveServerCwd(undefined), undefined);
            assert.strictEqual(resolveServerCwd([], filePath), undefined);
        } finally {
            fs.rmSync(tmp, { recursive: true, force: true });
        }
    });

    test('normalizes MSYS / Git Bash POSIX drive prefix on Windows', () => {
        const input = '/c/Users/test/java';
        const normalized = normalizePath(input);
        if (process.platform === 'win32') {
            assert.strictEqual(normalized, 'C:/Users/test/java');
        } else {
            assert.strictEqual(normalized, input);
        }
    });

    test('inspects existing Java executable or handles non-existent gracefully', () => {
        const result = inspectJavaExecutable('non_existent_java_binary_12345');
        assert.strictEqual(result.valid, false);
        assert.ok(result.error);
    });

    test('starts Java LanguageClient successfully and connects to bnd LSP jar', async () => {
        const workspaceRoot = path.resolve(__dirname, '../../../../');
        const jarPath = path.join(workspaceRoot, 'server', 'biz.aQute.bnd.lsp.jar');

        const executable: Executable = {
            command: 'java',
            args: ['-jar', jarPath],
            options: { env: process.env },
        };
        const serverOptions: ServerOptions = {
            run: executable,
            debug: executable,
        };
        const clientOptions: LanguageClientOptions = {
            documentSelector: [{ scheme: 'file', language: 'bnd' }],
            initializationOptions: { workspaceTrusted: true },
            // Not disposed: the server may still write stderr after stop, and a client-owned channel would be closed by then.
            outputChannel: vscode.window.createOutputChannel('Test bnd Language Server', { log: true }),
            initializationFailedHandler: (err) => {
                console.error('Test LSP initializationFailedHandler caught:', err);
                return false;
            },
        };

        const client = new LanguageClient(
            'testBndLanguageServer',
            'Test bnd Language Server',
            serverOptions,
            clientOptions
        );
        client.getFeature('workspace/executeCommand').initialize = () => {};
        const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'bnd-effective-'));

        try {
            await client.start();
            assert.ok(client.initializeResult, 'Client should have initializeResult');
            assert.ok(client.initializeResult.capabilities, 'Capabilities should be present');
            assert.ok(client.initializeResult.capabilities.executeCommandProvider?.commands.includes(effectiveCommand));
            const lock = JSON.parse(fs.readFileSync(path.join(workspaceRoot, 'server', 'bundled-jars.json'), 'utf8')).jars['biz.aQute.bnd.lsp.jar'];
            assert.deepStrictEqual(client.initializeResult.serverInfo,
                { name: 'bnd Language Server', version: `${lock['Bundle-Version']} (${lock['Git-SHA']})` });
            const disposed = await executeServerCommand(client, launchDisposeCommand, ['unknown-launch']);
            assert.deepStrictEqual(disposed, { disposed: false });
            const cancellation = new vscode.CancellationTokenSource();
            try {
                const withToken = await executeServerCommand(client, launchDisposeCommand, ['unknown-launch'], cancellation.token);
                assert.deepStrictEqual(withToken, { disposed: false });
            } finally {
                cancellation.dispose();
            }
            const file = path.join(temporary, 'launch.bndrun');
            fs.writeFileSync(file, 'deleted: disk\nvalue: saved\n');
            const uri = vscode.Uri.file(file).toString();
            await client.sendNotification('textDocument/didOpen', {
                textDocument: { uri, languageId: 'bnd', version: 1, text: 'value: unsaved\nnew: ${value}\n' },
            });
            const result = parseEffectiveResult(await client.sendRequest('workspace/executeCommand', {
                command: effectiveCommand,
                arguments: [{ uri, documentVersion: 1, expanded: true, merged: true }],
            }));
            assert.strictEqual(result.documentVersion, 1);
            assert.strictEqual(result.rows.find(row => row.key === 'new')?.value, 'unsaved');
            assert.ok(!result.rows.some(row => row.key === 'deleted'));
            assert.ok(result.rows.find(row => row.key === 'value')?.provenances.some(origin => origin.uri));
            await client.sendNotification('textDocument/didChange', {
                textDocument: { uri, version: 2 }, contentChanges: [{ text: 'value: changed\n' }],
            });
            const stale = await client.sendRequest<{ code: string }>('workspace/executeCommand', {
                command: effectiveCommand, arguments: [{ uri, documentVersion: 1 }],
            });
            assert.strictEqual(stale.code, 'staleDocument');
            assert.strictEqual(fs.readFileSync(file, 'utf8'), 'deleted: disk\nvalue: saved\n');

            for (const [index, newline] of ['\n', '\r\n'].entries()) {
                const lines = ['Bundle-Version: 1', '  Bundle-Name:   ', '-buildpath: \\', '  example.long.name,\\', '  x'];
                await client.sendNotification('textDocument/didChange', {
                    textDocument: { uri, version: index + 3 }, contentChanges: [{ text: lines.join(newline) }],
                });
                const response = await client.sendRequest<ProtocolDocumentSymbol[]>('textDocument/documentSymbol', {
                    textDocument: { uri },
                });
                const symbols = await client.protocol2CodeConverter.asDocumentSymbols(response);
                assert.strictEqual(symbols.length, 3);
                for (const symbol of symbols) {
                    assert.ok(symbol.range.contains(symbol.selectionRange), symbol.name);
                    assert.strictEqual(symbol.range.end.character, lines[symbol.range.end.line].length);
                }
                assert.strictEqual(symbols[1].selectionRange.start.character, 2);
                assert.strictEqual(symbols[1].selectionRange.end.character, 13);
                assert.strictEqual(symbols[2].range.end.line, 4);
            }
        } catch (err: any) {
            console.error('client.start() threw:', err);
            assert.fail(err);
        } finally {
            if (client.isRunning()) await client.stop();
            fs.rmSync(temporary, { recursive: true, force: true });
        }
    });
});
