#!/usr/bin/env node
// Downloads the bnd CLI JAR of a release channel from the bndtools Artifactory and verifies its SHA-1.
//
//   node scripts/bndCli.mjs <snapshot|rc|release> <output-file>   prints the resolved version
//   node scripts/bndCli.mjs resolve <snapshot|rc|release>         prints the resolved version and URL only
//
// snapshot  newest X.Y.Z-SNAPSHOT build (update-snapshot)
// rc        newest X.Y.Z-RCn (update-rc)
// release   latest release (update-rc, which also holds the releases)
//
// Pre-releases of the extension test against `snapshot`, release builds against `release`. A bnd built from a local
// checkout is only for local development; see DEV.md.

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = 'https://bndtools.jfrog.io/artifactory';
const artifact = 'biz/aQute/bnd/biz.aQute.bnd';

async function text(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`GET ${url} failed: ${response.status} ${response.statusText}`);
    return response.text();
}

const versionsOf = xml => [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map(match => match[1]);

function parse(version) {
    const match = /^(\d+)\.(\d+)\.(\d+)(?:-(SNAPSHOT|RC(\d+)))?$/.exec(version);
    if (!match) return undefined;
    return { numbers: match.slice(1, 4).map(Number), qualifier: match[4], rc: match[5] ? Number(match[5]) : undefined };
}

function compare(a, b) {
    const left = parse(a);
    const right = parse(b);
    for (let i = 0; i < 3; i++) {
        if (left.numbers[i] !== right.numbers[i]) return left.numbers[i] - right.numbers[i];
    }
    // 7.5.0 sorts above 7.5.0-RC3
    const rank = parsed => parsed.qualifier === undefined ? Infinity : parsed.rc ?? 0;
    return rank(left) - rank(right);
}

export function pickVersion(channel, versions) {
    const wanted = versions.filter(version => {
        const parsed = parse(version);
        if (!parsed) return false;
        if (channel === 'snapshot') return parsed.qualifier === 'SNAPSHOT';
        if (channel === 'rc') return parsed.rc !== undefined;
        return parsed.qualifier === undefined;
    });
    return wanted.sort(compare).pop();
}

export async function resolve(channel) {
    if (!['snapshot', 'rc', 'release'].includes(channel)) throw new Error(`unknown channel ${channel}`);
    const repo = channel === 'snapshot' ? 'update-snapshot' : 'update-rc';
    const root = `${base}/${repo}/${artifact}`;
    const version = pickVersion(channel, versionsOf(await text(`${root}/maven-metadata.xml`)));
    if (!version) throw new Error(`no ${channel} version of biz.aQute.bnd found in ${repo}`);
    if (channel !== 'snapshot') return { version, url: `${root}/${version}/biz.aQute.bnd-${version}.jar` };
    const metadata = await text(`${root}/${version}/maven-metadata.xml`);
    const stamp = /<snapshot>\s*<timestamp>([^<]+)<\/timestamp>\s*<buildNumber>([^<]+)<\/buildNumber>/.exec(metadata);
    if (!stamp) throw new Error(`no snapshot build recorded for ${version}`);
    const build = `${version.replace('-SNAPSHOT', '')}-${stamp[1]}-${stamp[2]}`;
    return { version: build, url: `${root}/${version}/biz.aQute.bnd-${build}.jar` };
}

async function download({ version, url }, file) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`GET ${url} failed: ${response.status} ${response.statusText}`);
    const data = Buffer.from(await response.arrayBuffer());
    const expected = (await text(`${url}.sha1`)).trim().split(/\s+/)[0];
    const actual = crypto.createHash('sha1').update(data).digest('hex');
    if (expected !== actual) throw new Error(`SHA-1 mismatch for ${url}: expected ${expected}, got ${actual}`);
    fs.writeFileSync(file, data);
    return version;
}

const [first, second] = process.argv.slice(2);
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    try {
        if (first === 'resolve') {
            const resolved = await resolve(second);
            console.log(`${resolved.version} ${resolved.url}`);
        } else if (first && second) {
            console.log(await download(await resolve(first), second));
        } else {
            throw new Error('usage: node scripts/bndCli.mjs <snapshot|rc|release> <output-file> | resolve <channel>');
        }
    } catch (error) {
        console.error(`bndCli: ${error.message}`);
        process.exit(1);
    }
}
