# Installing the Bnd VS Code Extension

## Quick Install (from pre-built VSIX)

Download `bnd-<version>.vsix` from the assets of the matching [GitHub Release](https://github.com/peterkir/vscode-bnd-plugin/releases). Successful Release runs for `vX.Y.Z` tags on main history attach the VSIX produced by the validated CI build together with its SHA-256; the release notes list the provenance of the bundled language server JARs. Marketplace publication additionally requires the `VSCE_PAT` Actions secret.

For the published Marketplace version, install extension **`klibio.bnd`**:

```bash
code --install-extension klibio.bnd --force
```

Every successful CI build of `main` is also published as a Marketplace **pre-release** (version `major.(minor+1).<build>`, for example `0.27.123`). To follow it, use **Switch to Pre-Release Version** on the extension page or:

```bash
code --install-extension klibio.bnd --pre-release --force
```

### Option A: Via VS Code UI

1. Open Visual Studio Code.
2. Open the Extensions view with `Ctrl+Shift+X` (Windows/Linux) or `Cmd+Shift+X` (macOS).
3. Click the `...` (More Actions) menu at the top-right of the Extensions panel.
4. Select **Install from VSIX…**
5. Select the downloaded `bnd-<version>.vsix`.
6. Click **Install**.
7. Reload VS Code if prompted.

### Option B: Via Command Line

```bash
code --install-extension /path/to/bnd-<version>.vsix
```

## Build from Source

If you want to rebuild the extension (e.g., after updating the completion data):

### Prerequisites

- [Node.js](https://nodejs.org/) 20 (matches CI)
- [npm](https://www.npmjs.com/) (bundled with Node.js)
- VS Code 1.146.0 or later.
- Java 17 or later for the bundled bnd language server and bnd CLI. Native Java project import additionally requires Red Hat Java 1.56 or later and Java 21 or later for JDT LS.

### Build Steps

```bash
# Navigate to the extension directory
cd vscode-bnd-plugin

# Install client dependencies (includes vscode-languageclient)
npm ci

# Install language server dependencies
npm ci --prefix server

# Compile client + server TypeScript
npm run compile:all

# Compile VS Code extension tests
npm run compile:tests

# Run VS Code extension tests
# Set BND_SOURCE_REPO to an existing bnd source checkout first.
# Set BND_CLI_JAR to a bnd CLI 7.4.0 JAR for invocation tests.
npm test

# Package as a .vsix file
npm run package
```

This produces `bnd-<version>.vsix` in the current directory.  
Install it using either option above.

## Publish to the Visual Studio Marketplace

Publisher is **`klibio`**, extension ID **`klibio.bnd`**. Follow the [development-to-Marketplace workflow](DEV.md#6-publishing): local tests, signed-off commit and PR, successful PR CI plus isolated remote VSIX testing, merge to main, successful main CI plus artifact testing, then push the matching release tag.

Merging to main publishes a Marketplace pre-release, not a release. Pushing an annotated `vX.Y.Z` tag on main starts the Release workflow: it validates the tag (`npm run release:check -- vX.Y.Z`: strict version format, tag equal to the package version, changelog section, version above the previous release tag and the latest Marketplace release, bundled JARs matching `server/bundled-jars.json`), runs the complete CI build and test suite for that commit, attaches that VSIX to a GitHub Release, and publishes the same file to Marketplace only when Actions secret `VSCE_PAT` is configured. Verify the publish step and installed Marketplace version; a successful GitHub Release alone is not proof of Marketplace publication.

For testing an unreleased PR artifact, use [remote PR build testing](DEV.md#step-2-test-the-remote-pr-build). For recovery or manual publication of a verified VSIX, use [release retries and manual publishing](DEV.md#step-5-retry-or-publish-manually). Never put access tokens in shell command arguments or committed files.

### Validate Against Upstream Java Source

The extension tests can validate CLI command parity against bnd Java source in `biz.aQute.bnd/src/aQute/bnd/main/bnd.java`.

Before `npm test`, set one of:

- `BND_SOURCE_REPO=<path-to-bnd-repo>`
- `BND_JAVA_REPO=<path-to-bnd-repo>`

If neither is set, tests also try sibling folder `../bnd`. If no source repo is available, parity checks are skipped; this is not full validation for a code change. See [local testing](DEV.md#4-local-testing) for source and CLI test prerequisites.

## Language Server Startup Modes

The extension can launch the bnd server in different modes depending on your setup:

```jsonc
{
  "bnd.server.enabled": true,
  "bnd.server.mode": "java",
  "bnd.server.jar": "",
  "bnd.server.javaExecutable": "",
  "bnd.server.jvmArgs": [],
  "bnd.server.socketPort": 5007
}
```

- `bnd.server.enabled: false` starts no language server process. The single compact bnd configuration status bar item opens switches for the language server, automatic build, and CLI commands. Turning off the language server also turns off automatic build. The Java project import in the Java language server is not affected.
- `java` uses `biz.aQute.bnd.lsp.jar` and provides full bndlib-backed features. By default the bundled language server of the extension build is used (the bnd master snapshot in pre-releases, the pinned bnd release in releases; `bnd.server.bundledChannel` switches); run **bnd: Select Language Server JAR...** to switch to a release, snapshot, custom URL, or local JAR (settings `bnd.server.jarSource`, `bnd.server.jarVersion`, `bnd.server.jarUrl`, `bnd.server.jarSha256`, `bnd.server.jar`).
- `node` runs the TypeScript LSP directly, providing completion and hover support.
- `socket` connects to a running TCP socket server.
- If the JAR is missing, the extension warns and falls back to the Node-based server. Resolve, build, and macro commands require the Java server or a compatible socket server.

### Parallel Use with Eclipse Bndtools

With `bnd.eclipse.detect` (default `true`), the extension reports an Eclipse instance that has the bnd workspace open through an **Eclipse** status bar item next to the compact bnd configuration item. **bnd: Configure Parallel Use with Eclipse...** creates `cnf/ext/vscode-outputs.bnd`, which gives VS Code the output directories `bin.vscode`, `bin_test.vscode`, and `generated.vscode`, clears `java.project.resourceFilters` for the workspace, and removes the classpath container of earlier extension versions from Eclipse `.classpath` files; **bnd: Eclipse Parallel Use...** lists the related actions. The Java project import does not change the metadata of Eclipse Bndtools projects. See [Parallel use with Eclipse Bndtools](README.md#parallel-use-with-eclipse-bndtools) for the detection limits and the generated file, and [Sharing a workspace directory between Eclipse Bndtools and VS Code](docs/shared-workspace-conflicts.md) for the complete setup.

### Feature Requirements

The bnd Activity Bar includes an independent **Explorer** and **Repositories**.
The file tree uses `bnd.explorer.exclude` (exact names, default `.git` and
`node_modules`) rather than `files.exclude`.

- **Repositories**, **Effective Properties**, and **Resolution** require a trusted workspace and a Java server advertising their commands. Older custom JARs and socket servers may lack them; use the bundled JAR or update the custom server.
- **Resolution** appears in the bottom Panel. It accepts saved `.bnd` and `.jar` files, not `.bndrun` files, and compares capabilities only among selected resources; it is not a full OSGi resolver.
- `.jar` files open in the read-only **bnd JAR Viewer** by default. Its **Tree** page works locally; its **Print** page requires `bnd.jar.printText` from the Java server.
- **Run/Debug OSGi** requires workspace trust, the Java server, and [Debugger for Java](https://marketplace.visualstudio.com/items?itemName=vscjava.vscode-java-debug). See [Run and Debug](walkthroughs/06-launch-debug.md) and [Browse Repositories](walkthroughs/07-repositories.md).

Native bnd project import runs independently in Red Hat Java's JDT LS. After
upgrading an existing unmanaged Java workspace, run **Java: Clean Java Language
Server Workspace** and allow reimport. For subsequent classpath refreshes,
use **Java: Reload Projects** and check
`java.configuration.updateBuildConfiguration`. Use execution-environment
names such as `JavaSE-21` in `java.configuration.runtimes`.

## Verifying the Installation

1. Open any `.bnd` or `.bndrun` file in VS Code.
2. You should see syntax highlighting immediately.
3. Press `Ctrl+Space` on an empty line to see instruction/header completions.
4. Type `${` and press `Ctrl+Space` to see macro completions.
5. Hover over any known instruction (e.g., `-buildpath`) to see documentation.
6. Open the Command Palette and run `bnd: Restart Language Server`.
7. Confirm the server starts in the selected mode and that LSP-backed commands like `bnd: Resolve Runbundles (LSP)` and `bnd: Evaluate Macro (LSP)` work.

## Troubleshooting Language Server Startup

1. Open **View: Output** and select **bnd Language Server**. The first initialization exception usually appears before any process-exit message.
2. Run **Developer: Show Running Extensions** and confirm only the intended bnd extension is active.
3. Run **Developer: Open Logs Folder**, then inspect the current window's `exthost/exthost.log` and `exthost/output_logging_*/*bnd Language Server.log` files.
4. Enable Java server debug logging and run **bnd: Restart Language Server**:

```jsonc
{
  "bnd.server.jvmArgs": [
    "-Dorg.slf4j.simpleLogger.defaultLogLevel=debug"
  ]
}
```

5. Temporarily set `bnd.server.mode` to `node`. If completion and hover then work, the extension host and document activation are healthy and the problem is specific to Java startup or Java server initialization.

An exit code of `0` means the Java process shut down cleanly. Look earlier in the output for the initialization error that caused the language client to send `shutdown` and `exit`.

## Uninstalling

1. Open the Extensions view (`Ctrl+Shift+X`).
2. Search for "OSGi with bnd/bndtools".
3. Click the gear icon and select **Uninstall**.
