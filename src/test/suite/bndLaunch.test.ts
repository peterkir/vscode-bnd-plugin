import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';
import {
    BndDebugConfigurationProvider,
    BndLaunchCodeLensProvider,
    LaunchServer,
    hasRunSpec,
    hasTestpath,
    isLaunchTarget,
    isXmlEntityLimitError,
    launchDisposeCommand,
    launchPrepareCommand,
    parsePreparedLaunch,
    prepareLaunchWithBuildConfirmation,
    resolveJavaCommandExecutable,
    resolveLaunchJavaExecutable,
    sameExecutablePath,
    splitArguments,
    toJavaDebugConfiguration,
    withDisabledXmlEntityLimits,
} from '../../bndLaunch';

const prepared = {
    launchId: 'id-1',
    mainClass: 'aQute.launcher.pre.EmbeddedLauncher',
    classPaths: ['/ws/p/pre.jar'],
    vmArgs: ['-Dlauncher.properties=/ws/p/generated/launch.properties'],
    args: ['--one'],
    env: { A: '1', B: '2' },
    cwd: '/ws/p',
    javaExecutable: null,
    runee: 'JavaSE-17',
    name: 'p',
    warnings: [],
    sourcePaths: ['/ws/p/src'],
};

function log(): vscode.LogOutputChannel {
    return vscode.window.createOutputChannel('bnd launch test', { log: true });
}

suite('bnd launch', () => {
    test('offers launch files when invoked from another editor and accepts bnd Explorer nodes', async () => {
        await vscode.extensions.getExtension('klibio.bnd')!.activate();
        const document = await vscode.workspace.openTextDocument({ language: 'plaintext', content: 'x' });
        await vscode.window.showTextDocument(document);
        const window = vscode.window as unknown as Record<string, unknown>;
        const originals = { showQuickPick: window.showQuickPick, showWarningMessage: window.showWarningMessage };
        const picks: { label: string }[][] = [];
        const warnings: string[] = [];
        window.showQuickPick = async (items: { label: string }[]) => { picks.push(await items); return undefined; };
        window.showWarningMessage = async (message: string) => { warnings.push(message); return undefined; };
        try {
            await vscode.commands.executeCommand('bnd.launch.debug');
            assert.ok(picks.length === 1 || warnings.some(message => /No \.bndrun or bnd\.bnd files/.test(message)),
                `Expected a picker or a missing-files warning, got ${JSON.stringify(warnings)}`);
            for (const item of picks[0] ?? []) assert.ok(isLaunchTarget(item.label), item.label);
            warnings.length = 0;
            await vscode.commands.executeCommand('bnd.launch.run', { uri: vscode.Uri.file('/ws/p/readme.txt') });
            assert.ok(warnings.some(message => /Select a \.bndrun or bnd\.bnd file/.test(message)), JSON.stringify(warnings));
        } finally {
            Object.assign(window, originals);
            await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
        }
    });
    test('maps a prepared launch to a Java debug configuration', () => {
        const config = toJavaDebugConfiguration(prepared, {
            type: 'bnd', request: 'launch', name: 'my launch', vmArgs: '-Xmx1g "-Dx=a b"', args: ['--two'],
            env: { B: 'override' }, noDebug: true,
        }, '/jdk/bin/java');
        assert.strictEqual(config.type, 'java');
        assert.strictEqual(config.request, 'launch');
        assert.strictEqual(config.name, 'my launch');
        assert.strictEqual(config.mainClass, prepared.mainClass);
        assert.deepStrictEqual(config.classPaths, prepared.classPaths);
        assert.deepStrictEqual(config.sourcePaths, prepared.sourcePaths);
        assert.deepStrictEqual(config.vmArgs, [...prepared.vmArgs, '-Xmx1g', '-Dx=a b']);
        assert.deepStrictEqual(config.args, ['--one', '--two']);
        assert.deepStrictEqual(config.env, { A: '1', B: 'override' });
        assert.strictEqual(config.cwd, '/ws/p');
        assert.strictEqual(config.javaExec, '/jdk/bin/java');
        assert.strictEqual(config.noDebug, true);
        assert.strictEqual(config.console, 'integratedTerminal');
        assert.strictEqual(config.shortenCommandLine, 'auto');
        assert.strictEqual(config.__bndLaunchId, 'id-1');
    });

    test('prefers explicit and server Java executables over -runee lookup', () => {
        const base = { type: 'bnd', request: 'launch', name: 'x' };
        assert.strictEqual(toJavaDebugConfiguration({ ...prepared, javaExecutable: '/server/java' }, base, '/runee/java').javaExec, '/server/java');
        assert.strictEqual(toJavaDebugConfiguration(prepared, { ...base, javaExec: '/user/java' }, '/runee/java').javaExec, '/user/java');
        assert.strictEqual(toJavaDebugConfiguration(prepared, base).javaExec, undefined);
    });

    test('resolves -runee runtime when server returns its own JVM as default javaExecutable', async () => {
        const serverJava = '/jdk-21/bin/java';
        const expected25 = path.join('/jdk-25', 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
        const warnings: string[] = [];
        const find25 = async (runee: string) => runee === 'JavaSE-25' ? { home: '/jdk-25', major: 25 } : undefined;

        assert.strictEqual(
            await resolveLaunchJavaExecutable({ javaExecutable: serverJava, runee: 'JavaSE-25' }, {}, serverJava, find25, w => warnings.push(w)),
            expected25,
        );
        assert.strictEqual(
            await resolveLaunchJavaExecutable({ javaExecutable: '/explicit/bin/java', runee: 'JavaSE-25' }, {}, serverJava, find25, w => warnings.push(w)),
            '/explicit/bin/java',
        );
        assert.strictEqual(
            await resolveLaunchJavaExecutable({ javaExecutable: serverJava, runee: 'JavaSE-25' }, { javaExec: '/user/bin/java' }, serverJava, find25, w => warnings.push(w)),
            '/user/bin/java',
        );
        assert.strictEqual(
            await resolveLaunchJavaExecutable({ javaExecutable: serverJava, runee: 'JavaSE-99' }, {}, serverJava, find25, w => warnings.push(w)),
            serverJava,
        );
        assert.strictEqual(warnings.length, 1);
        assert.match(warnings[0], /JavaSE-99/);
        assert.ok(sameExecutablePath('/jdk-21/bin/java', '/jdk-21/bin/../bin/java'));
        assert.ok(!sameExecutablePath('/jdk-21/bin/java', '/jdk-25/bin/java'));
    });

    test('resolves a PATH-selected server JVM through its java.home before comparing', async () => {
        const settings = '    java.class.version = 65.0\n    java.home = /jdk-21\n    java.vendor = Eclipse Adoptium\n';
        const bin = (home: string) => path.join(home, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
        const serverJava = resolveJavaCommandExecutable('java', () => settings);
        assert.strictEqual(serverJava, bin('/jdk-21'));
        assert.strictEqual(resolveJavaCommandExecutable('java', () => undefined), 'java');
        assert.strictEqual(resolveJavaCommandExecutable('java', () => 'no settings'), 'java');
        assert.strictEqual(
            await resolveLaunchJavaExecutable({ javaExecutable: bin('/jdk-21'), runee: 'JavaSE-25' }, {}, serverJava,
                async () => ({ home: '/jdk-25', major: 25 })),
            bin('/jdk-25'),
        );
    });

    test('reads java.home of the java command on PATH', () => {
        const resolved = resolveJavaCommandExecutable('java');
        assert.ok(path.isAbsolute(resolved), resolved);
    });

    test('parses server responses and reports launch errors', () => {
        assert.strictEqual(parsePreparedLaunch(prepared).launchId, 'id-1');
        assert.throws(() => parsePreparedLaunch({ error: 'x', errors: ['No -runfw set'] }), /No -runfw set/);
        assert.throws(() => parsePreparedLaunch({ error: 'Launching requires a trusted workspace.' }), /trusted/);
        assert.throws(() => parsePreparedLaunch({ launchId: 'x' }), /incompatible/);
        assert.throws(() => parsePreparedLaunch(null), /incompatible/);
    });

    test('validates bundles before launch and asks before retrying with a build', async () => {
        const requests: Record<string, unknown>[] = [];
        const server: LaunchServer = {
            supports: async () => true,
            execute: async (_command, args) => {
                requests.push(args[0] as Record<string, unknown>);
                return requests.length === 1
                    ? { error: 'Bundle file "generated/app.jar" does not exist, given error is null' }
                    : prepared;
            },
        };
        const window = vscode.window as unknown as Record<string, unknown>;
        const originals = { withProgress: window.withProgress, showWarningMessage: window.showWarningMessage };
        let warning: { message: string; detail: string; modal: boolean } | undefined;
        const progress: string[] = [];
        window.withProgress = async (options: { title: string }, task: () => Promise<unknown>) => {
            progress.push(options.title);
            return task();
        };
        window.showWarningMessage = async (message: string, options: { detail: string; modal: boolean }, button: string) => {
            warning = { message, detail: options.detail, modal: options.modal };
            assert.strictEqual(button, 'Build and Launch');
            return button;
        };
        try {
            const result = await prepareLaunchWithBuildConfirmation(server,
                { uri: vscode.Uri.file('/ws/app.bndrun').toString(), kind: 'run', tests: [] });
            assert.strictEqual(result?.launchId, prepared.launchId);
            assert.deepStrictEqual(requests.map(request => request.build), [false, true]);
            assert.ok(warning?.modal);
            assert.match(warning?.message ?? '', /bundle files are missing/i);
            assert.match(warning?.detail ?? '', /generated\/app\.jar/);
            assert.deepStrictEqual(progress, ['bnd: Validating app.bndrun', 'bnd: Building and preparing app.bndrun']);
        } finally {
            Object.assign(window, originals);
        }
    });

    test('cancels missing-bundle launch without building and does not prompt on other errors', async () => {
        const requests: Record<string, unknown>[] = [];
        const server: LaunchServer = {
            supports: async () => true,
            execute: async (_command, args) => {
                requests.push(args[0] as Record<string, unknown>);
                return { error: requests.length === 1 ? 'Bundle file "generated/app.jar" does not exist' : 'No -runfw set' };
            },
        };
        const window = vscode.window as unknown as Record<string, unknown>;
        const originals = { withProgress: window.withProgress, showWarningMessage: window.showWarningMessage };
        let prompts = 0;
        window.withProgress = async (_options: unknown, task: () => Promise<unknown>) => task();
        window.showWarningMessage = async () => { prompts++; return undefined; };
        try {
            const request = { uri: vscode.Uri.file('/ws/app.bndrun').toString(), kind: 'run' as const, tests: [] };
            assert.strictEqual(await prepareLaunchWithBuildConfirmation(server, request), undefined);
            assert.deepStrictEqual(requests.map(item => item.build), [false]);
            await assert.rejects(prepareLaunchWithBuildConfirmation(server, request, false), /No -runfw set/);
            assert.strictEqual(prompts, 1);
        } finally {
            Object.assign(window, originals);
        }
    });

    test('splits command line arguments', () => {
        assert.deepStrictEqual(splitArguments(undefined), []);
        assert.deepStrictEqual(splitArguments(['a b']), ['a b']);
        assert.deepStrictEqual(splitArguments(` -a  "b c" 'd' "" `), ['-a', 'b c', 'd', '']);
    });

    test('detects launch targets and run or test specifications', () => {
        assert.ok(isLaunchTarget('/ws/p/app.bndrun'));
        assert.ok(isLaunchTarget('/ws/p/bnd.bnd'));
        assert.ok(!isLaunchTarget('/ws/p/sub.bnd'));
        assert.ok(hasTestpath('x: y\n-testpath: \\\n  junit\n'));
        assert.ok(!hasTestpath('# -testpath: junit\n'));
        assert.ok(hasRunSpec('-runfw: org.apache.felix.framework\n'));
        assert.ok(hasRunSpec('-runbundles = a\n'));
        assert.ok(!hasRunSpec('-runvm: -Xmx1g\n'));
    });

    test('requires a Java language server with launch support', async () => {
        const calls: string[] = [];
        const server: LaunchServer = {
            supports: async () => false,
            execute: async command => { calls.push(command); return undefined; },
        };
        const channel = log();
        const original = vscode.window.showErrorMessage;
        const messages: string[] = [];
        (vscode.window as { showErrorMessage: unknown }).showErrorMessage = async (message: string) => {
            messages.push(message);
            return undefined;
        };
        try {
            const result = await new BndDebugConfigurationProvider(server, channel)
                .resolveDebugConfigurationWithSubstitutedVariables(undefined,
                    { type: 'bnd', request: 'launch', name: 'x', target: '/ws/p/app.bndrun' });
            assert.strictEqual(result, undefined);
            assert.deepStrictEqual(calls, []);
            assert.ok(messages.some(message => /Java bnd Language Server/.test(message)), messages.join('\n'));
        } finally {
            (vscode.window as { showErrorMessage: unknown }).showErrorMessage = original;
            channel.dispose();
        }
    });

    test('disposes the server launch when the Java session terminates', async () => {
        const calls: unknown[][] = [];
        const server: LaunchServer = {
            supports: async command => command === launchDisposeCommand || command === launchPrepareCommand,
            execute: async (command, args) => { calls.push([command, ...args]); return { disposed: true }; },
        };
        const channel = log();
        try {
            const provider = new BndDebugConfigurationProvider(server, channel);
            const session = (configuration: vscode.DebugConfiguration) => ({ configuration }) as unknown as vscode.DebugSession;
            provider.onSessionTerminated(session({ type: 'java', request: 'launch', name: 'x' }));
            provider.onSessionTerminated(session({ type: 'java', request: 'launch', name: 'x', __bndLaunchId: 'id-9' }));
            await new Promise(resolve => setTimeout(resolve, 10));
            assert.deepStrictEqual(calls, [[launchDisposeCommand, 'id-9']]);
        } finally {
            channel.dispose();
        }
    });

    test('keeps launch properties for terminal launches without debugger until relaunch', async () => {
        const calls: unknown[][] = [];
        const server: LaunchServer = {
            supports: async command => command === launchDisposeCommand,
            execute: async (command, args) => { calls.push([command, ...args]); return { disposed: true }; },
        };
        const channel = log();
        try {
            const provider = new BndDebugConfigurationProvider(server, channel);
            const session = (configuration: vscode.DebugConfiguration) => ({ configuration }) as unknown as vscode.DebugSession;
            const base = { type: 'java', request: 'launch', name: 'x', noDebug: true, console: 'integratedTerminal', __bndLaunchTarget: '/ws/app.bndrun' };
            provider.onSessionTerminated(session({ ...base, __bndLaunchId: 'id-1' }));
            await new Promise(resolve => setTimeout(resolve, 10));
            assert.deepStrictEqual(calls, []);
            provider.onSessionTerminated(session({ ...base, __bndLaunchId: 'id-2' }));
            await new Promise(resolve => setTimeout(resolve, 10));
            assert.deepStrictEqual(calls, [[launchDisposeCommand, 'id-1']]);
        } finally {
            channel.dispose();
        }
    });

    test('runs each launch file without debugging in its own task terminal and replaces only a relaunched target', async () => {
        const calls: unknown[][] = [];
        let next = 0;
        const server: LaunchServer = {
            supports: async () => true,
            execute: async (command, args) => {
                calls.push([command, ...args]);
                return command === launchPrepareCommand ? { ...prepared, launchId: `id-${++next}`, javaExecutable: '/jdk/bin/java' } : { disposed: true };
            },
        };
        const channel = log();
        const executions: { task: vscode.Task; terminated: boolean }[] = [];
        const window = vscode.window as unknown as Record<string, unknown>;
        const originalProgress = window.withProgress;
        window.withProgress = async (_options: unknown, task: () => Promise<unknown>) => task();
        try {
            let provider: BndDebugConfigurationProvider;
            provider = new BndDebugConfigurationProvider(server, channel, async task => {
                const execution = {
                    task, terminated: false,
                    terminate() { this.terminated = true; provider.onTaskEnded(this as unknown as vscode.TaskExecution); },
                };
                executions.push(execution);
                return execution as unknown as vscode.TaskExecution;
            });
            const launch = (target: string) => provider.resolveDebugConfigurationWithSubstitutedVariables(undefined,
                { type: 'bnd', request: 'launch', name: `bnd run: ${target}`, target, noDebug: true });
            await launch('/ws/p/a.bndrun');
            await launch('/ws/p/b.bndrun');
            assert.strictEqual(executions.length, 2);
            assert.deepStrictEqual(executions.map(item => item.terminated), [false, false]);
            assert.deepStrictEqual(executions.map(item => item.task.definition.target), ['/ws/p/a.bndrun', '/ws/p/b.bndrun']);
            assert.deepStrictEqual(executions.map(item => item.task.name), ['bnd run: /ws/p/a.bndrun', 'bnd run: /ws/p/b.bndrun']);
            assert.strictEqual(executions[0].task.presentationOptions.panel, vscode.TaskPanelKind.Dedicated);
            const execution = executions[0].task.execution as vscode.ProcessExecution;
            assert.strictEqual(execution.process, '/jdk/bin/java');
            assert.deepStrictEqual(execution.args, [...prepared.vmArgs, '-cp', prepared.classPaths[0], prepared.mainClass, ...prepared.args]);
            assert.strictEqual(execution.options?.cwd, prepared.cwd);
            assert.ok(!calls.some(call => call[0] === launchDisposeCommand), 'running launches keep their launcher files');

            await launch('/ws/p/a.bndrun');
            assert.deepStrictEqual(executions.map(item => item.terminated), [true, false, false]);
            assert.deepStrictEqual(calls.filter(call => call[0] === launchDisposeCommand), [[launchDisposeCommand, 'id-1']]);

            provider.onTaskEnded(executions[1] as unknown as vscode.TaskExecution);
            await new Promise(resolve => setTimeout(resolve, 10));
            assert.deepStrictEqual(calls.filter(call => call[0] === launchDisposeCommand).map(call => call[1]), ['id-1', 'id-2']);
        } finally {
            window.withProgress = originalProgress;
            channel.dispose();
        }
    });

    test('detects XML entity limit errors and offers an action to disable them', async () => {
        assert.strictEqual(
            isXmlEntityLimitError('ParseError at [row,col]:[276335,139]\nMessage: JAXP00010003: The length of entity "[xml]" is "100.001" that exceeds the "100.000" limit set by "jdk.xml.maxGeneralEntitySizeLimit".'),
            true
        );
        assert.strictEqual(isXmlEntityLimitError('No -runfw set'), false);
        assert.deepStrictEqual(
            withDisabledXmlEntityLimits(['-Xmx2g', '-Djdk.xml.maxGeneralEntitySizeLimit=100000']),
            [
                '-Xmx2g',
                '-Djdk.xml.maxGeneralEntitySizeLimit=0',
                '-Djdk.xml.totalEntitySizeLimit=0',
                '-Djdk.xml.entityExpansionLimit=0',
            ]
        );

        const server: LaunchServer = {
            supports: async () => true,
            execute: async () => ({ error: 'Message: JAXP00010003: limit set by "jdk.xml.maxGeneralEntitySizeLimit".' }),
        };
        const channel = log();
        const provider = new BndDebugConfigurationProvider(server, channel);
        const window = vscode.window as unknown as Record<string, unknown>;
        const originals = { withProgress: window.withProgress, showErrorMessage: window.showErrorMessage };
        const cfg = vscode.workspace.getConfiguration('bnd');
        const prevGlobal = cfg.inspect<string[]>('server.jvmArgs')?.globalValue;
        const buttons: string[][] = [];
        window.withProgress = async (_options: unknown, task: () => Promise<unknown>) => task();
        window.showErrorMessage = async (_message: string, ...items: string[]) => {
            buttons.push(items);
            return items[0];
        };
        const updatedEvent = new Promise<void>(resolve => {
            const listener = vscode.workspace.onDidChangeConfiguration(event => {
                if (event.affectsConfiguration('bnd.server.jvmArgs')) {
                    listener.dispose();
                    resolve();
                }
            });
        });
        try {
            await provider.resolveDebugConfigurationWithSubstitutedVariables(undefined, {
                type: 'bnd', request: 'launch', name: 'xml-fail', target: '/ws/p/app.bndrun', noDebug: true,
            });
            await Promise.race([
                updatedEvent,
                new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for bnd.server.jvmArgs update')), 2000)),
            ]);
            assert.deepStrictEqual(buttons, [['Disable XML Entity Limits']]);
            const updated = vscode.workspace.getConfiguration('bnd').get<string[]>('server.jvmArgs', []);
            assert.ok(updated.includes('-Djdk.xml.maxGeneralEntitySizeLimit=0'));
            assert.ok(updated.includes('-Djdk.xml.totalEntitySizeLimit=0'));
            assert.ok(updated.includes('-Djdk.xml.entityExpansionLimit=0'));
        } finally {
            Object.assign(window, originals);
            await cfg.update('server.jvmArgs', prevGlobal, vscode.ConfigurationTarget.Global);
            channel.dispose();
        }
    });

    test('offers run and test CodeLens actions', async () => {
        const provider = new BndLaunchCodeLensProvider();
        const bndrun = await vscode.workspace.openTextDocument({ language: 'bnd', content: '-runfw: x\n' });
        assert.deepStrictEqual(provider.provideCodeLenses(bndrun), [], 'untitled documents have no lenses');
        const titles = (text: string, file: string) => provider.provideCodeLenses({
            uri: vscode.Uri.file(file), getText: () => text,
        } as vscode.TextDocument).map(lens => lens.command?.title);
        assert.deepStrictEqual(titles('', '/ws/p/app.bndrun'), ['Run OSGi', 'Debug OSGi']);
        assert.deepStrictEqual(titles('-testpath: junit\n', '/ws/p/bnd.bnd'), ['Run OSGi tests', 'Debug OSGi tests']);
        assert.deepStrictEqual(titles('Bundle-Version: 1\n', '/ws/p/bnd.bnd'), []);
    });
});
