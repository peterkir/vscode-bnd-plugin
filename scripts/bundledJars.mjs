#!/usr/bin/env node
// Maintains the bundled Java JARs in server/ and their provenance lock file server/bundled-jars.json.
//
//   node scripts/bundledJars.mjs update [--channel release|snapshot] [--workspace <dir>]
//                                     copy freshly built JARs from the bnd source checkout and rewrite the lock file
//   node scripts/bundledJars.mjs lock   [--channel release|snapshot] [--workspace <dir>]
//                                     rewrite the lock file for the JARs already in the channel folder
//   node scripts/bundledJars.mjs verify                       fail when a JAR does not match the lock file
//   node scripts/bundledJars.mjs notes                        print the provenance as Markdown (release notes)
//   node scripts/bundledJars.mjs channel release|snapshot     package-time only: make the channel the extension default
//
// Two channels are shipped: `release` (server/, the pinned latest bnd release) and `snapshot`
// (server/snapshot/, the pinned bnd master build). The lock file keeps the release entry at the top level
// (repository, branch, updated, jars) and the snapshot entry under `snapshot`. `--channel` defaults to release.
//
// The JARs are not published to a Maven repository; the lock file records the source repository, branch or tag,
// the commit and Bundle-Version from the JAR manifest, and the SHA-256 of the committed file.
//
// Environment:
//   BND_LSP_WORKSPACE   bnd source checkout for `update` and `lock` (default: ../../bndtools/bnd.wt/fea-bnd-ls)

import * as cp from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverDir = path.join(repoRoot, 'server');
const lockName = 'server/bundled-jars.json';
const lockFile = path.join(repoRoot, lockName);

const channels = { release: serverDir, snapshot: path.join(serverDir, 'snapshot') };

// Lock key (relative to the channel folder) -> build output in the bnd workspace.
const jars = {
    'biz.aQute.bnd.lsp.jar': 'biz.aQute.bnd.lsp/generated/biz.aQute.bnd.lsp.jar',
    'jdtls/org.bndtools.jdtls.adapter.jar': 'org.bndtools.jdtls.adapter/generated/org.bndtools.jdtls.adapter.jar',
};
const manifestHeaders = ['Bundle-SymbolicName', 'Bundle-Version', 'Git-SHA', 'Git-Descriptor'];

const [command, ...rest] = process.argv.slice(2);
const option = name => { const index = rest.indexOf(name); return index >= 0 ? rest[index + 1] : undefined; };
const channelName = option('--channel') ?? 'release';

function fail(message) {
    console.error(`bundledJars: ${message}`);
    process.exit(1);
}

function git(cwd, ...args) {
    const result = cp.spawnSync('git', args, { cwd, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${result.stderr.trim()}`);
    return result.stdout.trim();
}

function sha256(file) {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** Reads META-INF/MANIFEST.MF from a JAR (deflate or stored entries, no ZIP64). */
function readManifest(file) {
    const buffer = fs.readFileSync(file);
    let eocd = -1;
    for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
        if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error(`${file}: not a ZIP archive`);
    const count = buffer.readUInt16LE(eocd + 10);
    let p = buffer.readUInt32LE(eocd + 16);
    for (let i = 0; i < count; i++) {
        if (buffer.readUInt32LE(p) !== 0x02014b50) throw new Error(`${file}: corrupt central directory`);
        const method = buffer.readUInt16LE(p + 10);
        const compressedSize = buffer.readUInt32LE(p + 20);
        const nameLength = buffer.readUInt16LE(p + 28);
        const extraLength = buffer.readUInt16LE(p + 30);
        const commentLength = buffer.readUInt16LE(p + 32);
        const local = buffer.readUInt32LE(p + 42);
        const name = buffer.toString('utf8', p + 46, p + 46 + nameLength);
        if (name === 'META-INF/MANIFEST.MF') {
            const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
            const compressed = buffer.subarray(start, start + compressedSize);
            const text = (method === 0 ? compressed : zlib.inflateRawSync(compressed)).toString('utf8');
            return parseManifest(text);
        }
        p += 46 + nameLength + extraLength + commentLength;
    }
    throw new Error(`${file}: META-INF/MANIFEST.MF not found`);
}

function parseManifest(text) {
    const headers = {};
    let current;
    for (const line of text.split(/\r?\n/)) {
        if (line.startsWith(' ') && current) {
            headers[current] += line.slice(1);
        } else {
            const colon = line.indexOf(':');
            if (colon < 0) continue;
            current = line.slice(0, colon);
            headers[current] = line.slice(colon + 1).trim();
        }
    }
    return headers;
}

function describe(file) {
    const manifest = readManifest(file);
    const entry = { sha256: sha256(file), size: fs.statSync(file).size };
    for (const header of manifestHeaders) {
        if (manifest[header] !== undefined) entry[header] = manifest[header];
    }
    return entry;
}

function workspaceDir() {
    const dir = path.resolve(repoRoot, option('--workspace') ?? process.env.BND_LSP_WORKSPACE ?? '../../bndtools/bnd.wt/fea-bnd-ls');
    if (!fs.existsSync(path.join(dir, 'cnf'))) fail(`bnd workspace not found at ${dir} (use --workspace or BND_LSP_WORKSPACE)`);
    return dir;
}

function readLock() {
    if (!fs.existsSync(lockFile)) fail(`${lockName} is missing; run "npm run server:lock"`);
    return JSON.parse(fs.readFileSync(lockFile, 'utf8'));
}

function channelDir(channel) {
    if (!channels[channel]) fail(`unknown channel "${channel}"; use release or snapshot`);
    return channels[channel];
}

const entryOf = (lock, channel) => (channel === 'release' ? lock : lock.snapshot);

/** Describes where a channel's JARs come from: the branch, or the tag when the checkout is detached on one. */
function sourceRef(workspace) {
    const branch = git(workspace, 'branch', '--show-current');
    if (branch) return branch;
    try {
        return git(workspace, 'describe', '--tags', '--exact-match', 'HEAD');
    } catch {
        return git(workspace, 'rev-parse', 'HEAD');
    }
}

function writeLock(workspace, channel) {
    const previous = fs.existsSync(lockFile) ? JSON.parse(fs.readFileSync(lockFile, 'utf8')) : {};
    const entry = {
        repository: git(workspace, 'remote', 'get-url', 'origin'),
        branch: sourceRef(workspace),
        updated: new Date().toISOString().slice(0, 10),
        jars: {},
    };
    for (const key of Object.keys(jars)) {
        entry.jars[key] = describe(path.join(channelDir(channel), key));
    }
    const lock = channel === 'release' ? { ...entry, ...(previous.snapshot ? { snapshot: previous.snapshot } : {}) } : { ...previous, snapshot: entry };
    fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n');
    console.log(`wrote ${lockName} (${channel})`);
}

function update() {
    const workspace = workspaceDir();
    const dir = channelDir(channelName);
    for (const [key, source] of Object.entries(jars)) {
        const from = path.join(workspace, source);
        if (!fs.existsSync(from)) fail(`${from} missing; build it first (./gradlew :${source.split('/')[0]}:jar)`);
        fs.mkdirSync(path.dirname(path.join(dir, key)), { recursive: true });
        fs.copyFileSync(from, path.join(dir, key));
        console.log(`copied ${source}`);
    }
    writeLock(workspace, channelName);
}

function verify() {
    const lock = readLock();
    const problems = [];
    for (const channel of Object.keys(channels)) {
        const entry = entryOf(lock, channel);
        if (!entry) { problems.push(`${channel}: channel not in lock file`); continue; }
        for (const key of Object.keys(jars)) {
            const expected = entry.jars?.[key];
            const file = path.join(channels[channel], key);
            const label = `${channel}/${key}`;
            if (!expected) { problems.push(`${label}: not in lock file`); continue; }
            if (!fs.existsSync(file)) { problems.push(`${label}: file missing`); continue; }
            const actual = describe(file);
            for (const field of Object.keys(expected)) {
                if (actual[field] !== expected[field]) problems.push(`${label}: ${field} is ${actual[field]}, lock says ${expected[field]}`);
            }
        }
    }
    if (problems.length) fail(`bundled JARs do not match ${lockName}; run "npm run server:lock" after an intentional update\n  ${problems.join('\n  ')}`);
    console.log(`bundled JARs match ${lockName}`);
}

function notes() {
    const lock = readLock();
    const lines = ['## Bundled language server', ''];
    for (const channel of Object.keys(channels)) {
        const entry = entryOf(lock, channel);
        if (!entry) continue;
        const web = entry.repository.replace(/\.git$/, '');
        const title = channel === 'release' ? 'Release channel (default of releases)' : 'Snapshot channel (default of pre-releases)';
        lines.push(`### ${title}`, '', `Built from ${web} (\`${entry.branch}\`):`, '');
        for (const [key, jar] of Object.entries(entry.jars)) {
            const commit = jar['Git-SHA'] ? `[\`${jar['Git-SHA'].slice(0, 10)}\`](${web}/commit/${jar['Git-SHA']})` : 'unknown commit';
            const bsn = (jar['Bundle-SymbolicName'] ?? key).split(';')[0];
            lines.push(`- \`${key}\` — ${bsn} ${jar['Bundle-Version'] ?? ''}, commit ${commit}, SHA-256 \`${jar.sha256}\``);
        }
        lines.push('');
    }
    console.log(lines.join('\n'));
}

/** Package time only: the JDT LS adapter is a static contribution, so it follows the default channel. */
function setDefaultChannel(channel) {
    const dir = channelDir(channel);
    if (channel !== 'release') {
        for (const key of Object.keys(jars).filter(key => key.includes('/'))) {
            fs.copyFileSync(path.join(dir, key), path.join(serverDir, key));
        }
    }
    fs.writeFileSync(path.join(serverDir, 'channel.json'), JSON.stringify({ defaultChannel: channel }) + '\n');
    console.log(`default language server channel: ${channel}`);
}
try {
    switch (command) {
        case 'update': update(); break;
        case 'lock': writeLock(workspaceDir(), channelName); break;
        case 'verify': verify(); break;
        case 'notes': notes(); break;
        case 'channel': setDefaultChannel(rest[0]); break;
        default:
            console.error('usage: node scripts/bundledJars.mjs update|lock [--channel release|snapshot] [--workspace <dir>] | verify | notes | channel release|snapshot');
            process.exit(2);
    }
} catch (error) {
    fail(error.message);
}
