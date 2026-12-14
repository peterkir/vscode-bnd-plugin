import * as fs from 'fs';
import * as http from 'http';
import * as https from 'https';
import * as tls from 'tls';
import { HttpProxyAgent } from 'http-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';
import * as vscode from 'vscode';

const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 60_000;

export interface ProxySettings {
    /** Value of the VS Code `http.proxy` setting. */
    proxy?: string;
    /** Value of the VS Code `http.proxyStrictSSL` setting. */
    strictSSL?: boolean;
    /** Value of the VS Code `http.proxyAuthorization` setting. */
    authorization?: string;
    /** Value of `bnd.http.caFile`: a PEM bundle trusted in addition to the built-in root certificates. */
    caFile?: string;
}

/** Built-in roots plus the configured PEM file; throws a message naming the setting when the file is unusable. */
export function loadTrustedCertificates(caFile: string | undefined): string[] | undefined {
    const file = caFile?.trim();
    if (!file) {
        return undefined;
    }
    try {
        const pem = fs.readFileSync(file, 'utf8');
        if (!pem.includes('BEGIN CERTIFICATE')) {
            throw new Error('the file contains no PEM certificate');
        }
        return [...tls.rootCertificates, pem];
    } catch (error) {
        throw new Error(`bnd.http.caFile ${file} cannot be used: ${error instanceof Error ? error.message : error}`);
    }
}

/**
 * Explains the usual causes of a failed download and the setting that fixes each of them.
 * `code` is the Node.js error code, if any; `message` the error text.
 */
export function networkErrorHint(code: string | undefined, message: string, proxy?: string): string | undefined {
    const text = `${code ?? ''} ${message}`;
    if (/SELF_SIGNED_CERT|UNABLE_TO_VERIFY_LEAF|UNABLE_TO_GET_ISSUER|CERT_HAS_EXPIRED|CERT_UNTRUSTED|certificate/i.test(text)) {
        return 'The TLS certificate is not trusted, typically because a proxy or firewall inspects HTTPS. Set bnd.http.caFile to '
            + 'your organisation\'s CA bundle (PEM), or add the CA to the operating system trust store and enable http.systemCertificates. '
            + 'Switching http.proxyStrictSSL off works but is insecure.';
    }
    if (/\b407\b/.test(text)) {
        return 'The proxy requires authentication. Put the credentials in http.proxy or set http.proxyAuthorization.';
    }
    if (/\b(401|403)\b/.test(text)) {
        return 'Access was denied. Check the credentials and the repository URL in bnd.cli.mavenRepository or bnd.cli.snapshotRepository.';
    }
    if (/\b404\b/.test(text)) {
        return 'The file was not found. Check the version and the repository URL in bnd.cli.mavenRepository or bnd.cli.snapshotRepository.';
    }
    if (/ENOTFOUND|EAI_AGAIN/.test(text)) {
        return `The host name cannot be resolved. Check the network connection${proxy ? '' : ', or set http.proxy when a proxy is required'}.`;
    }
    if (/ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|timed out/i.test(text)) {
        return proxy
            ? 'The connection failed. Check that the proxy in http.proxy (or HTTPS_PROXY) is reachable and allows this host, or add the host to NO_PROXY.'
            : 'The connection failed or timed out. When a proxy is required, set http.proxy or the HTTPS_PROXY environment variable; otherwise check the firewall.';
    }
    return undefined;
}

function noProxyEntries(env: NodeJS.ProcessEnv): string[] {
    const raw = env.NO_PROXY ?? env.no_proxy ?? '';
    return raw.split(',').map(entry => entry.trim().toLowerCase()).filter(Boolean);
}

/** Implements the de-facto NO_PROXY semantics: `*`, suffix matching and optional port. */
export function isProxyBypassed(targetUrl: string, env: NodeJS.ProcessEnv = process.env): boolean {
    const entries = noProxyEntries(env);
    if (entries.length === 0) {
        return false;
    }
    if (entries.includes('*')) {
        return true;
    }

    const target = new URL(targetUrl);
    const host = target.hostname.toLowerCase();
    const port = target.port || (target.protocol === 'https:' ? '443' : '80');

    return entries.some(entry => {
        const [entryHost, entryPort] = entry.startsWith('[')
            ? [entry, '']
            : [entry.replace(/:\d+$/, ''), entry.match(/:(\d+)$/)?.[1] ?? ''];
        if (entryPort && entryPort !== port) {
            return false;
        }
        const normalized = entryHost.replace(/^\./, '');
        return host === normalized || host.endsWith(`.${normalized}`);
    });
}

/** Settings take precedence over the environment; protocol-specific variables win over generic ones. */
export function resolveProxyUrl(
    targetUrl: string,
    settings: ProxySettings = {},
    env: NodeJS.ProcessEnv = process.env,
): string | undefined {
    if (isProxyBypassed(targetUrl, env)) {
        return undefined;
    }

    const configured = settings.proxy?.trim();
    if (configured) {
        return configured;
    }

    const isHttps = new URL(targetUrl).protocol === 'https:';
    const candidates = isHttps
        ? [env.HTTPS_PROXY, env.https_proxy, env.HTTP_PROXY, env.http_proxy]
        : [env.HTTP_PROXY, env.http_proxy];

    return candidates.map(value => value?.trim()).find(Boolean) || undefined;
}

function proxySettingsFromConfiguration(): ProxySettings {
    const cfg = vscode.workspace.getConfiguration('http');
    return {
        proxy: cfg.get<string>('proxy', ''),
        strictSSL: cfg.get<boolean>('proxyStrictSSL', true),
        authorization: cfg.get<string>('proxyAuthorization', '') || undefined,
        caFile: vscode.workspace.getConfiguration('bnd.http').get<string>('caFile', '') || undefined,
    };
}

function createAgent(targetUrl: string, proxyUrl: string | undefined, strictSSL: boolean, ca?: string[]): http.Agent | undefined {
    if (!proxyUrl) {
        return undefined;
    }
    const options = { rejectUnauthorized: strictSSL, ...(ca ? { ca } : {}) };
    return new URL(targetUrl).protocol === 'https:'
        ? new HttpsProxyAgent(proxyUrl, options)
        : new HttpProxyAgent(proxyUrl, options);
}

export interface HttpGetOptions {
    /** Overrides the settings read from the `http.*` configuration section. */
    proxySettings?: ProxySettings;
    /** Receives one line per request describing the resolved proxy. */
    log?: (message: string) => void;
    /** Request timeout; defaults to 60 seconds. */
    timeoutMs?: number;
}

function requestOnce(
    targetUrl: string,
    options: HttpGetOptions,
    redirectsLeft: number,
): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
        const settings = options.proxySettings ?? proxySettingsFromConfiguration();
        const strictSSL = settings.strictSSL !== false;
        const proxyUrl = resolveProxyUrl(targetUrl, settings);
        let ca: string[] | undefined;
        try {
            ca = loadTrustedCertificates(settings.caFile);
        } catch (error) {
            reject(error);
            return;
        }
        const parsed = new URL(targetUrl);
        const transport = parsed.protocol === 'https:' ? https : http;

        options.log?.(`GET ${targetUrl}${proxyUrl ? ` via proxy ${proxyUrl}` : ' (direct)'}`);

        const headers: Record<string, string> = {
            'User-Agent': 'vscode-bnd',
            Accept: '*/*',
        };
        if (proxyUrl && settings.authorization) {
            headers['Proxy-Authorization'] = settings.authorization;
        }

        const request = transport.get(
            targetUrl,
            {
                agent: createAgent(targetUrl, proxyUrl, strictSSL, ca),
                headers,
                rejectUnauthorized: strictSSL,
                ...(ca ? { ca } : {}),
            } as https.RequestOptions,
            response => {
                const status = response.statusCode ?? 0;
                const location = response.headers.location;

                if (status >= 300 && status < 400 && location) {
                    response.resume();
                    if (redirectsLeft <= 0) {
                        reject(new Error(`Too many redirects while fetching ${targetUrl}`));
                        return;
                    }
                    resolve(requestOnce(new URL(location, targetUrl).toString(), options, redirectsLeft - 1));
                    return;
                }

                if (status < 200 || status >= 300) {
                    response.resume();
                    const failure = `Request failed with ${status} ${response.statusMessage ?? ''}`.trim();
                    const hint = networkErrorHint(undefined, failure, proxyUrl);
                    reject(new Error(hint ? `${failure} for ${targetUrl}. ${hint}` : failure));
                    return;
                }

                const chunks: Buffer[] = [];
                response.on('data', chunk => chunks.push(chunk as Buffer));
                response.on('error', reject);
                response.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
            },
        );

        const timeout = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
        request.setTimeout(timeout, () => {
            request.destroy(Object.assign(new Error(`Request to ${targetUrl} timed out after ${timeout} ms`), { code: 'ETIMEDOUT' }));
        });
        request.on('error', error => {
            const detail = proxyUrl ? ` (proxy ${proxyUrl})` : '';
            const code = (error as NodeJS.ErrnoException).code;
            const hint = networkErrorHint(code, error.message, proxyUrl);
            reject(Object.assign(new Error(`${error.message}${detail}${hint ? ` ${hint}` : ''}`), { code }));
        });
    });
}

/** HTTP GET honouring the VS Code proxy settings and the HTTP(S)_PROXY/NO_PROXY environment. */
export async function httpGet(targetUrl: string, options: HttpGetOptions = {}): Promise<Uint8Array> {
    return requestOnce(targetUrl, options, MAX_REDIRECTS);
}

export async function httpGetText(targetUrl: string, options: HttpGetOptions = {}): Promise<string> {
    return new TextDecoder('utf-8').decode(await httpGet(targetUrl, options));
}
