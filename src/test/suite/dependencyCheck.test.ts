import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { loadTrustedCertificates, networkErrorHint } from '../../bndHttp';
import {
    cliJarPath,
    cliResult,
    formatReport,
    javaExtensionResult,
    javaResult,
    networkResult,
    serverJarResult,
} from '../../dependencyCheck';

const jar = { path: '/ext/server/biz.aQute.bnd.lsp.jar', origin: 'bundled', exists: true, size: 10, isZip: true, configuredMissing: false };
const stopped = { state: 'stopped' } as const;

suite('Dependency check', () => {
    test('reports a missing Java runtime with every attempt and the ways to fix it', () => {
        const result = javaResult({
            allAttempted: [
                { executablePath: 'java', valid: false, error: 'spawn java ENOENT' },
                { executablePath: '/jdk11/bin/java', valid: true, major: 11, rawVersion: '11.0.2' },
            ],
        }, 'java');
        assert.strictEqual(result.status, 'error');
        assert.deepStrictEqual(result.detail, ['java: spawn java ENOENT', '/jdk11/bin/java: Java 11.0.2 is older than 17']);
        assert.ok(result.fixes.some(fix => fix.url?.includes('adoptium')));
        assert.ok(result.fixes.some(fix => fix.command === 'bnd.cli.selectJavaRuntime'));
        assert.deepStrictEqual(result.fixes.find(fix => fix.args)?.args, ['bnd.server.javaExecutable']);
    });

    test('accepts a usable Java runtime and ignores Java outside java mode', () => {
        const selected = { executablePath: '/jdk21/bin/java', valid: true, major: 21, rawVersion: '21.0.1' };
        assert.strictEqual(javaResult({ selected, allAttempted: [selected] }, 'java').status, 'ok');
        assert.strictEqual(javaResult({ allAttempted: [] }, 'node').status, 'info');
    });

    test('flags a missing, empty or damaged language server JAR', () => {
        assert.strictEqual(serverJarResult(jar, 'java', stopped).status, 'ok');
        for (const [broken, text] of [[{ exists: false }, 'does not exist'], [{ size: 0 }, 'is empty'], [{ isZip: false }, 'not a valid JAR']] as const) {
            const result = serverJarResult({ ...jar, ...broken }, 'java', stopped);
            assert.strictEqual(result.status, 'error');
            assert.match(result.summary, new RegExp(text));
            assert.ok(result.fixes.some(fix => fix.command === 'bnd.server.selectJar'));
        }
        const configured = serverJarResult({ ...jar, configuredMissing: true }, 'java', stopped);
        assert.strictEqual(configured.status, 'error');
        assert.deepStrictEqual(configured.fixes[0].args, ['bnd.server.jar']);
        assert.strictEqual(serverJarResult({ ...jar, origin: 'bundled (release JAR not downloaded yet)' }, 'java', stopped).status, 'warning');
        assert.strictEqual(serverJarResult(jar, 'java', { state: 'failed', message: 'boom' }).status, 'warning');
    });

    test('checks the configured bnd JAR without running the CLI', () => {
        assert.strictEqual(cliJarPath('"C:\\Program Files\\java.exe" -jar "C:\\tools\\bnd.jar"'), 'C:\\tools\\bnd.jar');
        assert.strictEqual(cliJarPath('java -jar /opt/bnd.jar'), '/opt/bnd.jar');
        assert.strictEqual(cliJarPath('bnd'), undefined);
        assert.strictEqual(cliResult('java -jar /opt/bnd.jar', file => file === '/opt/bnd.jar').status, 'ok');
        const missing = cliResult('java -jar /opt/bnd.jar', () => false);
        assert.strictEqual(missing.status, 'error');
        assert.ok(missing.fixes.some(fix => fix.command === 'bnd.cli.configureLib'));
        assert.strictEqual(cliResult('bnd', () => false).status, 'info');
    });

    test('offers to install the optional Red Hat Java extension', () => {
        assert.strictEqual(javaExtensionResult(true).status, 'ok');
        const missing = javaExtensionResult(false);
        assert.strictEqual(missing.status, 'info');
        assert.deepStrictEqual(missing.fixes[0].args, ['redhat.java']);
    });

    test('explains unreachable repositories and names the setting to change', () => {
        assert.strictEqual(networkResult('r', 'https://x/y', undefined, undefined).status, 'ok');
        const tls = networkResult('r', 'https://x/y', Object.assign(new Error('self-signed certificate in certificate chain'),
            { code: 'SELF_SIGNED_CERT_IN_CHAIN' }), undefined);
        assert.strictEqual(tls.status, 'warning');
        assert.match(tls.detail.join('\n'), /bnd\.http\.caFile/);
        assert.ok(tls.fixes.some(fix => fix.args?.[0] === 'bnd.http.caFile'));
        assert.match(formatReport([tls]), /\[WARNING\] r: Not reachable: https:\/\/x\/y[\s\S]*Fix: Configure the proxy/);
    });

    test('maps network failures to hints', () => {
        assert.match(networkErrorHint('UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'x')!, /bnd\.http\.caFile/);
        assert.match(networkErrorHint(undefined, 'Request failed with 407 Proxy Authentication Required')!, /http\.proxyAuthorization/);
        assert.match(networkErrorHint(undefined, 'Request failed with 404 Not Found')!, /bnd\.cli\.mavenRepository/);
        assert.match(networkErrorHint('ENOTFOUND', 'getaddrinfo ENOTFOUND repo')!, /set http\.proxy/);
        assert.doesNotMatch(networkErrorHint('ENOTFOUND', 'getaddrinfo ENOTFOUND repo', 'http://proxy:8080')!, /set http\.proxy/);
        assert.match(networkErrorHint('ETIMEDOUT', 'x', 'http://proxy:8080')!, /proxy in http\.proxy/);
        assert.match(networkErrorHint('ECONNRESET', 'x')!, /HTTPS_PROXY/);
        assert.strictEqual(networkErrorHint(undefined, 'something else'), undefined);
    });

    test('loads additional CA certificates and rejects unusable files', () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bnd-ca-'));
        try {
            const pem = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n';
            const good = path.join(directory, 'ca.pem');
            fs.writeFileSync(good, pem);
            const roots = loadTrustedCertificates(good)!;
            assert.strictEqual(roots[roots.length - 1], pem);
            assert.ok(roots.length > 1, 'built-in roots stay trusted');
            assert.strictEqual(loadTrustedCertificates(' '), undefined);
            fs.writeFileSync(path.join(directory, 'bad.pem'), 'not a certificate');
            assert.throws(() => loadTrustedCertificates(path.join(directory, 'bad.pem')), /bnd\.http\.caFile .*no PEM certificate/);
            assert.throws(() => loadTrustedCertificates(path.join(directory, 'missing.pem')), /bnd\.http\.caFile .*cannot be used/);
        } finally {
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });
});
