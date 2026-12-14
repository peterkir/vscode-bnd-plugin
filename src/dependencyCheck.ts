import * as fs from 'fs';
import * as vscode from 'vscode';
import { httpGet, networkErrorHint } from './bndHttp';
import type { ServerStatus } from './serverStatus';

export type DependencyStatus = 'ok' | 'warning' | 'error' | 'info';

export interface DependencyFix {
    title: string;
    command?: string;
    args?: unknown[];
    url?: string;
}

export interface DependencyResult {
    id: string;
    label: string;
    status: DependencyStatus;
    summary: string;
    detail: string[];
    fixes: DependencyFix[];
}

export interface JavaAttempt {
    executablePath: string;
    valid: boolean;
    major?: number;
    rawVersion?: string;
    error?: string;
}

export interface JavaProbe {
    selected?: JavaAttempt;
    allAttempted: JavaAttempt[];
}

export interface ServerJarProbe {
    path: string;
    origin: string;
    exists: boolean;
    size: number;
    isZip: boolean;
    /** `bnd.server.jar` is set but its file is missing, so another source was used. */
    configuredMissing: boolean;
}

export const javaDownloadUrl = 'https://adoptium.net/temurin/releases/?version=17';
const openSettings = 'workbench.action.openSettings';

const settingFix = (title: string, setting: string): DependencyFix =>
    ({ title, command: openSettings, args: [setting] });

export function javaResult(probe: JavaProbe, mode: string): DependencyResult {
    const base = { id: 'java', label: 'Java runtime (17 or newer)' };
    if (mode !== 'java') {
        return { ...base, status: 'info', summary: `Not used in ${mode} mode.`, detail: [], fixes: [] };
    }
    if (probe.selected) {
        const { executablePath, major, rawVersion } = probe.selected;
        return { ...base, status: 'ok', summary: `Java ${major} (${rawVersion}) at ${executablePath}`, detail: [], fixes: [] };
    }
    const detail = probe.allAttempted.map(attempt => attempt.error
        ? `${attempt.executablePath}: ${attempt.error}`
        : `${attempt.executablePath}: Java ${attempt.rawVersion} is older than 17`);
    return {
        ...base,
        status: 'error',
        summary: 'No Java 17 or newer was found. The language server falls back to the limited Node.js server, '
            + 'so repositories, builds, resolving and launching are unavailable.',
        detail,
        fixes: [
            { title: 'Install a Java 17 or newer JDK', url: javaDownloadUrl },
            { title: 'Select a Java runtime', command: 'bnd.cli.selectJavaRuntime' },
            settingFix('Set bnd.server.javaExecutable', 'bnd.server.javaExecutable'),
        ],
    };
}

export function serverJarResult(probe: ServerJarProbe, mode: string, status: ServerStatus): DependencyResult {
    const base = { id: 'server-jar', label: 'bnd Language Server JAR' };
    if (mode !== 'java') {
        return { ...base, status: 'info', summary: `Not used in ${mode} mode.`, detail: [], fixes: [] };
    }
    const detail = [`Source: ${probe.origin}`, `File: ${probe.path}`];
    const fixes: DependencyFix[] = [{ title: 'Select a language server JAR', command: 'bnd.server.selectJar' }];
    if (probe.configuredMissing) {
        return {
            ...base, status: 'error', detail, fixes: [settingFix('Fix bnd.server.jar', 'bnd.server.jar'), ...fixes],
            summary: 'bnd.server.jar points to a file that does not exist, so another JAR is used.',
        };
    }
    if (!probe.exists || probe.size === 0 || !probe.isZip) {
        const reason = !probe.exists ? 'does not exist' : probe.size === 0 ? 'is empty' : 'is not a valid JAR file';
        return {
            ...base, status: 'error', detail,
            summary: `The language server JAR ${reason}. Reinstall the extension or choose another JAR.`,
            fixes: [{ title: 'Reinstall the extension', command: 'workbench.extensions.action.showExtensionsWithIds', args: [['klibio.bnd']] }, ...fixes],
        };
    }
    if (probe.origin.includes('not downloaded yet')) {
        return { ...base, status: 'warning', summary: 'The selected download is not available yet; the bundled JAR is used meanwhile.', detail, fixes };
    }
    const running = status.state === 'failed' ? ` The last start failed: ${status.message}` : '';
    return { ...base, status: status.state === 'failed' ? 'warning' : 'ok', summary: `${probe.origin}.${running}`, detail, fixes: status.state === 'failed' ? fixes : [] };
}

/** The `-jar` target of a `bnd.cli.executable` such as `java -jar "/path/bnd.jar"`. */
export function cliJarPath(executable: string): string | undefined {
    const match = /(?:^|\s)-jar\s+(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(executable);
    return match?.[1] ?? match?.[2] ?? match?.[3];
}

/** Never runs the CLI; only the explicit bnd-cli: commands do that. */
export function cliResult(executable: string, jarExists: (file: string) => boolean): DependencyResult {
    const base = { id: 'cli', label: 'bnd CLI (only for bnd-cli: commands)' };
    const configure: DependencyFix = { title: 'Download or select a bnd CLI', command: 'bnd.cli.configureLib' };
    const setting = settingFix('Set bnd.cli.executable', 'bnd.cli.executable');
    const jar = cliJarPath(executable);
    if (jar) {
        return jarExists(jar)
            ? { ...base, status: 'ok', summary: `Uses ${jar}`, detail: [], fixes: [] }
            : { ...base, status: 'error', summary: `The configured bnd JAR does not exist: ${jar}`, detail: [], fixes: [configure, setting] };
    }
    if (!executable.trim() || executable.trim() === 'bnd') {
        return {
            ...base, status: 'info', detail: [], fixes: [configure, setting],
            summary: 'No bnd JAR configured; the extension downloads the latest release when online, otherwise `bnd` from PATH is used.',
        };
    }
    return { ...base, status: 'info', summary: `Uses \`${executable}\` (not verified)`, detail: [], fixes: [configure, setting] };
}

export function javaExtensionResult(installed: boolean): DependencyResult {
    const base = { id: 'redhat-java', label: 'Red Hat Java extension (optional)' };
    return installed
        ? { ...base, status: 'ok', summary: 'Installed. Its language server loads the bnd project importer.', detail: [], fixes: [] }
        : {
            ...base, status: 'info', detail: [],
            summary: 'Not installed. bnd works without it, but Java editing, debugging and the bnd project importer need it.',
            fixes: [{ title: 'Install Language Support for Java', command: 'workbench.extensions.installExtension', args: ['redhat.java'] }],
        };
}

export function networkResult(label: string, url: string, error: unknown, proxy: string | undefined): DependencyResult {
    const base = { id: `network-${url}`, label };
    if (!error) {
        return { ...base, status: 'ok', summary: `Reachable: ${url}`, detail: [], fixes: [] };
    }
    const message = error instanceof Error ? error.message : String(error);
    const code = (error as { code?: string })?.code;
    const hint = networkErrorHint(code, message, proxy);
    return {
        ...base, status: 'warning', summary: `Not reachable: ${url}`,
        detail: [message, ...(hint ? [hint] : [])],
        fixes: [
            settingFix('Configure the proxy (http.proxy)', 'http.proxy'),
            settingFix('Trust an organisation CA (bnd.http.caFile)', 'bnd.http.caFile'),
            settingFix('Use another repository (bnd.cli.mavenRepository)', 'bnd.cli.mavenRepository'),
        ],
    };
}

const icons: Record<DependencyStatus, string> = { ok: '$(pass)', warning: '$(warning)', error: '$(error)', info: '$(info)' };

export const statusIcon = (status: DependencyStatus): string => icons[status];

/** Plain-text report for the clipboard and bug reports. */
export function formatReport(results: readonly DependencyResult[]): string {
    return results.map(result => {
        const lines = [`[${result.status.toUpperCase()}] ${result.label}: ${result.summary}`, ...result.detail.map(line => `    ${line}`)];
        lines.push(...result.fixes.map(fix => `    Fix: ${fix.title}${fix.url ? ` (${fix.url})` : ''}`));
        return lines.join('\n');
    }).join('\n');
}

export interface DependencyHost {
    findJava(): JavaProbe;
    resolveServerJar(): { path: string; origin: string };
    serverStatus(): ServerStatus;
    showOutput(): void;
}

function probeServerJar(host: DependencyHost, config: vscode.WorkspaceConfiguration): ServerJarProbe {
    const { path: jarPath, origin } = host.resolveServerJar();
    let size = 0;
    let isZip = false;
    const exists = fs.existsSync(jarPath);
    if (exists) {
        try {
            size = fs.statSync(jarPath).size;
            const fd = fs.openSync(jarPath, 'r');
            const magic = Buffer.alloc(2);
            fs.readSync(fd, magic, 0, 2, 0);
            fs.closeSync(fd);
            isZip = magic.toString('latin1') === 'PK';
        } catch {
            isZip = false;
        }
    }
    const configured = (config.get<string>('server.jar', '') ?? '').trim();
    return { path: jarPath, origin, exists, size, isZip, configuredMissing: !!configured && origin.startsWith('bundled') };
}

async function probeUrl(url: string): Promise<unknown> {
    try {
        await httpGet(url, { timeoutMs: 10_000 });
        return undefined;
    } catch (error) {
        return error;
    }
}

const trimSlash = (value: string): string => value.replace(/\/+$/, '');

export async function collectDependencies(host: DependencyHost): Promise<DependencyResult[]> {
    const config = vscode.workspace.getConfiguration('bnd');
    const mode = config.get<string>('server.mode', 'java');
    const proxy = vscode.workspace.getConfiguration('http').get<string>('proxy', '') || process.env.HTTPS_PROXY || process.env.https_proxy;
    const release = `${trimSlash(config.get<string>('cli.mavenRepository', 'https://repo.maven.apache.org/maven2'))}/biz/aQute/bnd/biz.aQute.bnd/maven-metadata.xml`;
    const snapshot = `${trimSlash(config.get<string>('cli.snapshotRepository', 'https://bndtools.jfrog.io/artifactory/libs-snapshot-local'))}/biz/aQute/bnd/biz.aQute.bnd/maven-metadata.xml`;
    const [releaseError, snapshotError] = await Promise.all([probeUrl(release), probeUrl(snapshot)]);
    return [
        javaResult(host.findJava(), mode),
        serverJarResult(probeServerJar(host, config), mode, host.serverStatus()),
        cliResult(config.get<string>('cli.executable', 'bnd') ?? '', file => fs.existsSync(file)),
        javaExtensionResult(!!vscode.extensions.getExtension('redhat.java')),
        networkResult('Network: release repository', release, releaseError, proxy),
        networkResult('Network: snapshot repository', snapshot, snapshotError, proxy),
    ];
}

async function runFix(fix: DependencyFix): Promise<void> {
    if (fix.url) {
        await vscode.env.openExternal(vscode.Uri.parse(fix.url));
    } else if (fix.command) {
        await vscode.commands.executeCommand(fix.command, ...(fix.args ?? []));
    }
}

interface ResultPick extends vscode.QuickPickItem {
    result?: DependencyResult;
    copy?: boolean;
}

export async function showDependencyReport(results: DependencyResult[], host: DependencyHost): Promise<void> {
    const items: ResultPick[] = results.map(result => ({
        label: `${statusIcon(result.status)} ${result.label}`,
        description: result.summary,
        detail: [...result.detail, ...(result.fixes.length ? [`Fixes: ${result.fixes.map(fix => fix.title).join(' | ')}`] : [])].join('\n') || undefined,
        result,
    }));
    items.push({ label: '$(copy) Copy report to clipboard', copy: true }, { label: '$(output) Show Output', result: undefined });
    const picked = await vscode.window.showQuickPick(items, {
        title: 'bnd: Dependencies', placeHolder: 'Select an entry to see how to fix it', matchOnDescription: true, matchOnDetail: true,
    });
    if (!picked) {
        return;
    }
    if (picked.copy) {
        await vscode.env.clipboard.writeText(formatReport(results));
        void vscode.window.showInformationMessage('Dependency report copied to the clipboard.');
        return;
    }
    if (!picked.result) {
        host.showOutput();
        return;
    }
    const fixes = picked.result.fixes;
    if (!fixes.length) {
        return;
    }
    const fix = fixes.length === 1 ? fixes[0] : (await vscode.window.showQuickPick(
        fixes.map(candidate => ({ label: candidate.title, fix: candidate })),
        { title: picked.result.label, placeHolder: 'Choose a fix' },
    ))?.fix;
    if (fix) {
        await runFix(fix);
    }
}

export function registerDependencyCheck(context: vscode.ExtensionContext, host: DependencyHost): void {
    context.subscriptions.push(vscode.commands.registerCommand('bnd.dependencies.check', async () => {
        const results = await vscode.window.withProgress(
            { location: vscode.ProgressLocation.Notification, title: 'Checking bnd dependencies...' },
            () => collectDependencies(host),
        );
        await showDependencyReport(results, host);
    }));
}
