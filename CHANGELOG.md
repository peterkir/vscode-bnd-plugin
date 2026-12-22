# Changelog

## 0.38.1 (Unreleased)

### Changed
- Bundled language server JARs rebuilt from bnd `master` (`43b47158c1`), see `server/bundled-jars.json`.

## 0.38.0 (Unreleased)

### Added
- **Resolve Runbundles** in the bnd Explorer context menu, the editor context menu, and the editor title bar of `.bndrun` and `bnd.bnd` files that declare `-runrequires` or a merged `-runrequires.*` key, directly or in a file included with `-include`. The menus follow unsaved edits and changes to included files.
- **bnd: Resolve Runbundles (LSP)** also resolves `bnd.bnd` files, like the Bndtools Run tab, saves unsaved edits first, shows progress, and reports whether `-runbundles` were updated instead of the raw server reply. In the bnd Explorer it resolves a multi-selection.
- Run/Debug OSGi and Export Run in the menus appear only on `.bndrun` files and on `bnd.bnd` files with `-runfw` or `-runbundles`; Run/Debug OSGi tests only on files with `-testpath`; an `-include`d file counts.
- **Export Run** in the editor title run menu.
- **Build Project**, **Clean Project** and **Baseline Project** in the editor context and title menus of `.bnd` files; **Baseline Project** in the bnd Explorer context menu of `.bnd` files.
- **Evaluate Macro** in the editor context menu of bnd files with a selection; a single-line selection pre-fills the expression.
- **Add Resource to Resolution View...** in the editor context menu of `.bnd` files and the editor title menu of `.bnd` and `.jar` files.
- **Add to Repository...** (`bnd.repositories.addJars`) for `.jar` files in the Explorer, bnd Explorer and editor title menu: copies the JARs into a writable repository of the workspace.
- **bnd Explorer filter**: a funnel button in the bnd Explorer title bar (**Show Explorer Filter** / **Hide Explorer Filter**) turns on a **Filter Explorer** section with the **files to include** / **files to exclude** boxes of the Search view. The tree then shows only matching files and their folders. Patterns use Search semantics, the **Use Exclude Settings** button applies `files.exclude` and `search.exclude`, and the patterns are remembered per workspace. The section opens compact above the tree.
- Opening a `.bnd` or `.bndrun` file that does not declare `-standalone` (directly or via `-include`) inside an unloaded enclosing bnd workspace (`cnf/build.bnd` in an ancestor directory) now prompts to **Add to Workspace** or **Open Workspace** for the parent directory containing `cnf`, and switches to the **bnd** Activity Bar view.

### Fixed
- The documentation no longer describes **bnd: Resolve Runbundles (LSP)** as a dry run; it writes changed `-runbundles` back to the file.
- Bundled Java language server (`bndtools/bnd#7602`): `${.}` is now expanded to the document directory (matching bnd's `UTF8Properties.replaceHere`) in `-include` hovers, macro hovers, `-include` Go to Definition, and macro evaluation — including in standalone `.bndrun` and `.bnd` files without a loaded workspace. Resolved `-include` paths normalize `..` segments, strip `-`/`~` prefixes in Go to Definition, and macro completion offers `${.}` and uses standalone processors when no workspace is loaded.

## 0.37.3

### Fixed
- With a filter active, only repositories that contain matches start expanded (matches are checked in the background, so a slow repository does not block the list); **Expand Repositories with Matches** no longer expands repositories without matches and also reopens collapsed workspace roots.
- Eclipse features in the Repositories view now use the circled **F** icon, like the features toggle.

### Documentation
- Regenerated the Repositories screenshots (`repositories`, `repositories-search`, `repositories-p2`) and added `repositories-expand`; `scripts/screenshots.mjs` now drives the Filter Repositories webview instead of the removed quick-input filter commands.

## 0.37.2

### Changed
- Bundled language server JARs rebuilt from upstream `bndtools/bnd` `master` (`2ffd533506`, includes the standalone `.bndrun` repositories fix `bndtools/bnd#7592`), see `server/bundled-jars.json`. The lock no longer points at a fork, so the version can be released.
- Added the `create-release` agent skill (`.github/skills/create-release/SKILL.md`) documenting the release procedure.

## 0.37.1 (Unreleased)

### Fixed
- Windows test runs: path assertions in the CLI and Java inspection suites no longer fail on the lower-case drive letter that `Uri.fsPath` returns.

## 0.37.0 (Unreleased)

### Added
- **bnd Explorer** now automatically reveals and selects the active workspace file when opened (for example via Quick Open / `Cmd+P` or switching editor tabs) while the bnd Explorer view is visible, without stealing focus from the editor. Respects VS Code's `explorer.autoReveal` setting and `bnd.explorer.exclude`.

## 0.36.0 (Unreleased)

### Added
- **Expand Repositories with Matches** (`+`) button in the Repositories search header; shown while a filter or Advanced Search is active.
- **Reload Bnd Workspace** button (`$(sync)`) in the bnd explorer title bar. It refreshes the explorer, restarts the language server and, when the Java extension is installed, updates the Java project configuration of every `bnd.bnd` (clears its "build file has been changed" message).

### Changed
- The Eclipse features toggle in the Repositories search header now uses a circled capital **F** icon (struck through while features are hidden).

## 0.35.1 (Unreleased)

### Fixed
- Standalone `.bndrun` files inside a bnd workspace (including files that inherit `-standalone` transitively through `-include`) now resolve their own standalone repositories instead of the enclosing workspace's repositories (`bndtools/bnd#7592`), are detected as standalone when following the active editor, and refresh when an included `.bndrun` file changes.

## 0.35.0 (Unreleased)

### Added
- Standalone `.bndrun` support in the **Repositories** view (aligned with bndtools `bndtools/bnd#7578`):
  - **Show Repositories (standalone)** (`bnd.repositories.showForBndrun`) in the `.bndrun` editor title toolbar, Explorer / bnd Explorer context menus, and Command Palette pins a standalone `.bndrun` as a root in the Repositories view (without a Workspace repository).
  - **Close Standalone Repositories** (`bnd.repositories.closeStandalone`) removes a standalone `.bndrun` root from the view.
  - **Pin / Unpin Repositories View** (`bnd.repositories.pin`, `bnd.repositories.unpin`) in the view title bar: pinned by default; when unpinned, switching to an editor of a standalone `.bndrun` file automatically follows its repositories. Pin state and shown standalone `.bndrun` files persist per workspace.

### Fixed
- Set the Java language server's working directory to the first existing local workspace folder (or the extension's global storage directory when no folder is open). Previously, GUI-launched VS Code instances started the server in a read-only directory such as `/` on macOS, causing plugins in `-standalone` `.bndrun` files that resolve relative paths against `user.dir` (for example `BndPomRepository` with a relative `location`) to fail to index and report missing bundles during launch.

## 0.34.1 (Unreleased)

### Changed
- Bundled language server JARs rebuilt from bnd `master` (`9cb9db5558`), see `server/bundled-jars.json`.

## 0.34.0 (Unreleased)

### Changed
- The bndtools logo in the status bar tooltip is shown at 25% of its former size.
- **bnd: Configure Parallel Use with Eclipse...** no longer stops when `bin`, `testbin`, or `target-dir` are already defined in `cnf/build.bnd` or `cnf/ext/*.bnd` (for example Gradle defaults). After confirmation it appends `${vscode.outputs}` to those single-line definitions; removing the separate output reverts the edit.
- The Repositories view has a collapsed **Filter Repositories** header above the tree, modeled on the bndtools filter panel and the VS Code Search view. A magnifier button in the header title (or its expand arrow) opens Advanced Search: a **Package** / **Service** / **Other** selector with fields that depend on the selection. The text box filters bundles as you type (`*` and `?` wildcards). This replaces the **Filter Repositories...**, **Clear Repository Filter**, **Advanced Search...**, and **Clear Advanced Search** commands.

### Added
- The bnd Explorer offers **Open Preview** on Markdown files (`.md`, `.markdown`), like the built-in Explorer.
- **bnd: Check Dependencies** tests Java 17+, the language server JAR, the bnd CLI JAR, the optional Red Hat Java extension and the download repositories, and offers a fix for each problem (install Java, select a runtime, change a setting, install an extension). It is also offered from the language server menu, the Java-not-found warning, startup errors, and when the server process exits unexpectedly. The check never runs the bnd CLI.
- Setting `bnd.http.caFile`: a PEM file with extra trusted CA certificates for downloads behind an HTTPS-inspecting proxy.
- Failed downloads now say what to change: untrusted certificate, DNS, firewall or proxy, proxy authentication, access denied or not found.
- Repository workflow `bnd-watchdog.yml` watches `bndtools/bnd` `master` for new language server commits, rebuilds the bundled JARs, and opens a sync PR that leads to a Marketplace pre-release once merged.
- `scripts/bndCli.mjs` downloads the bnd CLI from the bndtools Artifactory (`snapshot`, `rc` or `release` channel). CI tests against the newest snapshot, the Release workflow against the latest release; it replaces the fixed 7.5.0 download from Maven Central.
- The release gate (`npm run release:check`) now requires `server/bundled-jars.json` to record `bndtools/bnd` as source repository, so a release never ships language server JARs built from a fork or topic branch.
- **Hide Eclipse Features** / **Show Eclipse Features** (eye button) in the Filter Repositories header toggles Eclipse features in the tree and in search results.

### Fixed
- The language server reloaded the workspace endlessly when it contained OSGi repositories: reloading deletes temporary `cnf/cache/index*.xml` files, and those deletions were reported back to the server as changes of the workspace. Changes below `cnf/cache` are no longer reported.`n- Launching a `.bndrun` or `bnd.bnd` file with `-runee` (including `-runee` inherited via `-include`) used the language server's own JVM instead of a matching configured Java runtime on macOS and Linux, because bnd's `ProjectLauncher.getJavaExecutable("java")` returns `<java.home>/bin/java` as the default. The client now treats a `javaExecutable` matching the language server's JVM as the default and resolves `-runee` against `java.configuration.runtimes` (then `bnd.cli.javaExecutable`, `JAVA_HOME`, and `PATH`). A server started with a bare `java` command (`bnd.server.javaExecutable: "java"` or the `PATH` fallback) is identified through the `java.home` the JVM reports, so this also works for it.`n`n## 0.33.2 (Unreleased)`n`n### Fixed`n- Launching a `.bndrun` or `bnd.bnd` file with `-runee` (including `-runee` inherited via `-include`) used the language server's own JVM instead of a matching configured Java runtime on macOS and Linux, because bnd's `ProjectLauncher.getJavaExecutable("java")` returns `<java.home>/bin/java` as the default. The client now treats a `javaExecutable` matching the language server's JVM as the default and resolves `-runee` against `java.configuration.runtimes` (then `bnd.cli.javaExecutable`, `JAVA_HOME`, and `PATH`). A server started with a bare `java` command (`bnd.server.javaExecutable: "java"` or the `PATH` fallback) is identified through the `java.home` the JVM reports, so this also works for it.`n`n## 0.33.1 (Unreleased)
- Launching a `.bndrun` or `bnd.bnd` file with `-runee` (including `-runee` inherited via `-include`) used the language server's own JVM instead of a matching configured Java runtime on macOS and Linux, because bnd's `ProjectLauncher.getJavaExecutable("java")` returns `<java.home>/bin/java` as the default. The client now treats a `javaExecutable` matching the language server's JVM as the default and resolves `-runee` against `java.configuration.runtimes` (then `bnd.cli.javaExecutable`, `JAVA_HOME`, and `PATH`). A server started with a bare `java` command (`bnd.server.javaExecutable: "java"` or the `PATH` fallback) is identified through the `java.home` the JVM reports, so this also works for it.

## 0.33.1

### Fixed
- Large OSGi and P2 repository XML indexes failed with `JAXP00010003` (`jdk.xml.maxGeneralEntitySizeLimit`) on Java 24 and later when launching or browsing repositories:
  - The extension now prepends `-Djdk.xml.maxGeneralEntitySizeLimit=0`, `-Djdk.xml.totalEntitySizeLimit=0`, and `-Djdk.xml.entityExpansionLimit=0` when starting the Java language server unless overridden in `bnd.server.jvmArgs`.
  - The bundled `biz.aQute.bnd.lsp` server also disables those three JDK XML entity size limits at startup when unset on the JVM command line (bndtools/bnd#7562).
  - If a launch still fails with a `JAXP00010003` / `jdk.xml.*` entity limit error (for example with an explicit limit or a custom server), the error notification now offers a **Disable XML Entity Limits** action that updates `bnd.server.jvmArgs` and restarts the language server.

## 0.33.0

### Added
- Hovering an `-include` instruction, its value, or a macro in it lists the included files as links that open them in an editor; missing files are marked (bndtools/bnd#7552).
- Selecting text that contains macros, for example `${fms-home}/fcc_base`, and hovering over the selection shows the value it evaluates to in the context of the file (`.bndrun`, project, or workspace) through `bnd.macro.expand`. Requires the Java language server and workspace trust.
- The bnd status bar item tooltip shows the extension version with the Git commit it was built from (`out/build-info.json`, written by `npm run compile`) and the running language server version with its Git commit, reported by the bundled server in `serverInfo` (bndtools/bnd#7553). The **bnd Language Server** output channel logs both at startup, and the language server menu shows the server version in its title. The bundled language server is built from the `vscode-bundle` branch of the bnd fork, which merges bndtools/bnd#7552 and bndtools/bnd#7553 into `master`.

### Fixed
- **Run OSGi** on a second `.bndrun` file stopped the framework of the first one. Debugger for Java names every terminal `Run: Launcher` and VS Code reused the idle terminal, interrupting the running JVM. A run without debugging in the integrated terminal now starts the JVM as a `bnd-launch` task in a dedicated terminal per launch file, so several launch files run side by side; launching the same file again stops only its previous run. Launcher files are deleted when the JVM ends, and these runs no longer need the Debugger for Java.

## 0.32.6

### Changed
- The extension now requires Visual Studio Code 1.146.0 or later (`engines.vscode`) and builds against the `@types/vscode` 1.146.0 typings, the latest published typings. The documentation lists the new minimum version.
- CI checks out the bnd source for the CLI parity tests from the `master` branch, because the upstream `fea-bnd-ls` branch was deleted.

## 0.32.5 (Unreleased)

### Fixed
- The Marketplace release and pre-release badges in the README showed "resource not found": shields.io had cached the failed lookup from before the `badges` branch existed. The badge URLs changed so the cache is bypassed.

## 0.32.4 (Unreleased)

### Changed
- The README starts with a link to the extension on the Visual Studio Marketplace and shows badges for the CI build status, test coverage, and the latest Marketplace release, Marketplace pre-release and GitHub release. The `codecov` coverage badge and the Marketplace release and pre-release badges are shields.io endpoint files that CI publishes on the `badges` branch (`scripts/coverageBadge.mjs` and the new `node scripts/release.mjs badges <dir>`), so no external coverage service or secret is needed and the retired shields.io Marketplace badges are avoided.

## 0.32.3 (Unreleased)

### Changed
- The CI build reports test coverage in the run summary and uploads the coverage report. Many more tests cover downloads, the bnd library and language server JAR pickers, the `bnd-cli:` commands, the status and configuration menus, the Resolution view, the bnd Explorer, command line helpers, export, and the Explorer build and clean commands (about 81 % of lines).

## 0.32.2 (Unreleased)

### Fixed
- Problem markers of open bnd files are recomputed after every automatic build. Before, a marker such as "Unused -privatepackage instructions" stayed until the file was edited or saved, even after the build packaged the classes.
- Dropping repository entries into a bnd editor formats them for the instruction under the cursor, also for multi-selections. `-runrequires` and `-runblacklist` get `osgi.identity;filter:='...'` requirements (with `version>=` for versions); other instructions such as `-buildpath` and `-runbundles` get `bsn;version=...`. Features can be dragged and are written as `osgi.identity` requirements with `type=org.eclipse.update.feature` (skipped for other instructions). Dropping after `-key:` or a trailing `\` starts the entries on a continuation line.

## 0.32.1 (Unreleased)

### Fixed
- Deleting a project's `generated` folder starts an automatic build of that project. The language server ignores everything below the target folder, so the extension reports the deletion as a change of the project's `bnd.bnd`. Only the default target folder `generated` is detected.

## 0.32.0 (Unreleased)

### Added
- The bnd explorer context menu offers **Build Project** and **Clean Project** on folders and `.bnd` files. On the workspace folder, build runs all projects of the workspace.

## 0.31.0 (Unreleased)

### Added
- Automatic build also runs when a file is deleted from a project and when the workspace is refreshed with **Refresh Workspace Files** in the bnd explorer. A refresh builds the projects that bnd finds out of date.

## 0.30.13 (Unreleased)

### Fixed
- The bnd configuration status bar item uses a new identifier. Profiles that hid the item under its earlier identifier while testing development builds no longer keep it hidden. Hide it again from the status bar context menu if you do not want it.

## 0.30.12 (Unreleased)

### Fixed
- The bnd logo in the status bar is missing unless a bnd product icon theme was selected. It is now contributed as the `bnd-logo` icon, which works with every product icon theme, and the extension no longer changes `workbench.productIconTheme`. The glyph in `media/bndtools-status.woff` was mis-scaled and rendered blank; it is rebuilt from the bnd logo.

## 0.30.10 (Unreleased)

### Fixed
- Workspace and fragment template application now asks to save unsaved file editors before continuing, avoiding the server-side unsaved-file rejection.
- The status bar has one resized bnd logo configuration control. Its popup switches the language server, automatic build, and CLI commands on or off. Language server and automatic build remain enabled by default; CLI commands remain hidden by default.

## 0.30.0 (Unreleased)

### Changed
- The automatic build status bar item opens a menu to enable or disable automatic build or show its output, like the language server status item.

### Fixed
- When an extension update leaves the automatic build setting unregistered until the window reloads, the build commands explain the problem and offer to reload instead of failing to write the setting.

## 0.29.0 (Unreleased)

### Added
- User documentation site at <https://peterkir.github.io/vscode-bnd-plugin/>, built from `docs/` with Jekyll and deployed by the new `Documentation site` workflow. It covers installation, every feature, the settings and command reference, and troubleshooting.
- Automatic (incremental) build. The new `bnd.build.auto` setting (default `true`, requires a trusted workspace) is passed to the bnd language server, which builds the affected projects when a `.bnd` file is saved or compiled classes change. A **bnd: auto-build** status bar item next to **bnd LS** shows idle, building (with the project), failed (with the error count), off, and untrusted states. The tooltip shows the last result and links to the new **bnd Build** output channel, which lists errors and warnings per project with timestamps. Successful builds raise no notification.
- Commands **bnd: Toggle Automatic Build**, **bnd: Enable Automatic Build**, **bnd: Disable Automatic Build**, and **bnd: Show Build Output**. The toggle writes `bnd.build.auto` to the User settings, or to the workspace settings when the workspace already sets it. Editing the setting directly is synchronized to the server and the status bar.
- The file watchers of the language client additionally report compiled classes in `bin` and `bin.vscode`, which the server needs to rebuild after the Java language server compiled.
- **bnd: Export Run (LSP)...** in the Command Palette and in the Explorer and bnd Explorer context menus of `.bndrun` and `bnd.bnd` files exports an executable JAR or a folder of the run bundles through the new language server command `bnd.export`, like the Bndtools export commands. It builds the workspace bundles of the run first, writes to `generated/export` of the owning project, and offers to reveal the result.
- Completion of the bundled Java server lists every bnd macro of the file's project or workspace with its help instead of a fixed list of 21, offers the attributes and directives of a header after `;` with their documented values, and offers `-runee` execution environments from bnd up to the running Java version.

### Changed
- Requires a bnd language server that advertises the `bndAutoBuild` experimental capability for automatic build. With older servers, and with the Node server, the status bar item stays hidden and `bnd.build.auto` has no effect.
- Rebuild the bundled Java language server and JDT-LS adapter from `fea-bnd-ls` commit `4abcec1a9` as `7.6.0.202611201211`, rebased onto bnd master `cdc565bb1`. They contain automatic builds, `bnd.export`, the completion changes above, and the cross-process locks of [bndtools/bnd#7533](https://github.com/bndtools/bnd/pull/7533) as merged, extended to the Maven index file, expanded JARs in `cnf/cache`, and the `.bndrun` write-back of resolve. A launch whose `-runstorage` another launch holds now fails before the JVM starts, with the holder in the message. Source provenance and checksums are recorded in `server/bundled-jars.json`.

### Fixed
- The Repositories view, the bnd Explorer, and the Eclipse parallel-use detection identify a bnd workspace only when a VS Code workspace folder itself contains `cnf/build.bnd`, as Eclipse Bndtools does. Before, every `cnf/build.bnd` below a workspace folder (for example in an `examples` directory) was listed as a separate workspace.

## 0.28.0

### Added
- `bnd.server.enabled` setting and **bnd: Enable/Disable Language Server** command to run the extension without a language server process. Syntax highlighting, the bnd Explorer, the JAR tree, and the bnd CLI commands keep working; server-backed features report that the server is disabled. The native Java project import in the Java language server is not affected.
- **bnd LS** status bar item (right side) showing the server state (starting, running with the actual mode, stopped, failed, disabled). Clicking it, or **bnd: Language Server Status...**, offers enable/disable, restart, and the output channel.
- Detection of an Eclipse instance that has the bnd workspace open, based on `.metadata/.lock_info` in the bnd workspace root and a check that the recorded process runs on this machine. An **Eclipse** status bar item next to **bnd LS** and a one-time warning per workspace report it; **bnd: Eclipse Parallel Use...** offers the related actions. `bnd.eclipse.detect` turns the detection off. The extension now activates when a workspace folder contains `cnf/build.bnd`, so the detection does not wait for a bnd file to be opened.
- **bnd: Configure Parallel Use with Eclipse...** creates, after confirmation, `cnf/ext/vscode-outputs.bnd`, which routes `bin`, `testbin`, and `target-dir` to `bin.vscode`, `bin_test.vscode`, and `generated.vscode` for the bnd driver `vscode`. Eclipse Bndtools, the bnd CLI, and Gradle keep their directories. The command also sets `java.project.resourceFilters` to `[]` for the workspace and removes the classpath container of earlier extension versions from the `.classpath` of Eclipse Bndtools projects. It refuses when the workspace configuration already defines the output keys, reports project overrides and launches with shared storage, and removes the file again on request.
- The extension passes the bnd driver name `vscode` to the language server, so workspaces can route tool-specific directories with `${driver}`.
- Extension API `getParallelEclipse()` returning the detected Eclipse instances.
- `docs/shared-workspace-conflicts.md`: how to use one workspace directory from Eclipse Bndtools and VS Code, what is separated or locked, and the remaining limits.

### Changed
- The native Java project import no longer changes `.project`, `.classpath`, or `.settings` of a project that Eclipse Bndtools manages. It keeps the classpath of such a project in memory, applies it again when Eclipse rewrites `.classpath`, and resolves the Bndtools classpath container. Before, it replaced natures and builders and wrote its own container into the file Eclipse reads.
- Rebuild the bundled Java language server and JDT-LS adapter from `fea-bnd-ls` commit `b4d9ecfc9` as `7.6.0.202611111429`, rebased onto bnd master `bb687ef7e`. They contain the cross-process locks proposed in [bndtools/bnd#7533](https://github.com/bndtools/bnd/pull/7533): P2 index validation, project build and clean, and launch storage are coordinated with other bnd processes that have the locks, and two P2 repositories that share one index file are reported as an error. Source provenance and checksums are recorded in `server/bundled-jars.json`.
- `npm run test:jdtls` additionally imports an Eclipse Bndtools project and checks that its metadata stays unchanged and that compiler output follows the `vscode` driver.

### Fixed
- Changing a `bnd.server.*` setting or restarting while the language server is still starting, or after a failed start, no longer leaves the previous client in place.
- A file added to or removed from the workspace configuration, for example in `cnf/ext`, takes effect in the language server and the Java project import without a restart.
- A launch whose framework could not be created no longer hangs in the launcher; it ends with an error.

## 0.27.2

### Fixed
- Show Eclipse features and their included bundles, included features, and requirements in OSGi indexed repositories as well as P2 repositories. The bundled Java server reads feature metadata directly from the index without downloading feature JARs, and hides feature-only bundle placeholders without hiding real bundles with the same identity.
- Advanced Search keeps Eclipse feature results expandable instead of treating them as bundle JARs. Feature member tooltips preserve the original requirement filter and optional status.

### Changed
- Rebuild the bundled Java language server and JDT-LS adapter from `fea-bnd-ls` commit `007598d18` as `7.6.0.202610301056`; source provenance and checksums are recorded in `server/bundled-jars.json`.

## 0.27.1

### Changed
- Rebase the bundled Java language server and JDT-LS adapter onto bnd remote master `3b32420170`, including the upstream P2 feature-visibility changes.
- Rebuild both bundled JARs from `fea-bnd-ls` commit `84bda2cf9` as `7.6.0.202610301013`; the LSP and JDT-LS bundle versions now follow the workspace `base.version`. Exact provenance and checksums are recorded in `server/bundled-jars.json`.

## 0.27.0

### Added
- `bnd: Clean Project (LSP)` cleans the project of the active or selected bnd file, or every project when run on a workspace file, through the bundled Java language server (`bnd.build.clean`).
- `bnd: Baseline Project (LSP)` baselines every bundle of a project against its `-baseline` repository (`bnd.baseline`) and writes the per-bundle and per-package report to the **bnd Language Server** output channel.

### Changed
- Bundled Java language server updated to `fea-bnd-ls` `131d8cb2ec` (7.5.0.202610300711): `bnd.build.clean` and `bnd.baseline` are implemented instead of returning `null`, and `bnd.resolve` accepts an optional `writeChanges` argument (default `true`) and reports `changed` and `written`.
- New `docs/FEATURE-MATRIX.md` compares bnd CLI, Bndtools, this extension, the language server, the MCP server, and the Gradle and Maven plugins.

## 0.26.1

### Changed
- Finalize the 0.26.1 release build for the VS Code extension and validate the packaged extension assets before publishing.

## 0.26.0

### Added
- Marketplace pre-release channel: every successful CI build of the default branch is published as a pre-release versioned `major.(minor+1).<run number>` (for example `0.27.123` while `package.json` says `0.26.0`), so VS Code users who opt into pre-releases follow `main`. Install with **Switch to Pre-Release Version** on the extension page.
- Tag-driven release gates (`npm run release:check -- vX.Y.Z`): strict `vX.Y.Z` annotated tag on the default branch, tag equal to the `package.json`/`package-lock.json` version, a `## X.Y.Z` section in this changelog, a version above the previous release tag and the latest Marketplace release, and no version reuse on the Marketplace.
- `server/bundled-jars.json` records the provenance of the bundled language server JARs (source repository, branch, build commit, `Bundle-Version`, SHA-256). `npm run server:update` refreshes the JARs from a bnd checkout, `npm run server:verify` (run by CI and the test suite) rejects JARs that do not match the lock file, and the GitHub Release notes list the provenance.

### Changed
- The Release workflow now runs the complete CI build and test suite for the tagged commit and publishes that identical VSIX to the GitHub Release and the Marketplace; it fails instead of silently skipping when a release gate is not met.
- Update the bundled `biz.aQute.bnd.lsp.jar` and `org.bndtools.jdtls.adapter.jar` to the language server rebased on bnd `7.5.0.RC1` (`fea-bnd-ls`, build `7.5.0.202610271339`); see `server/bundled-jars.json` for the exact provenance.

## 0.25.0

### Added
- User documentation with screenshots: README feature sections, a step-by-step **Workspace Wizards** guide from an empty folder to an Eclipse RCP application, a new *Create a Workspace* walkthrough step, and images in the existing walkthrough pages. `scripts/screenshots.mjs` regenerates the images from an Extension Development Host (see DEV.md).
- `examples/com.example.rcp`: the Eclipse RCP workspace generated by the wizards (E4 application and SWTBot tests), excluded from the VSIX. `scripts/exampleWorkspace.mjs` (`npm run example -- generate|import|prepare|test`) regenerates it headlessly through the bundled language server, copies it to a scratch folder for the Extension Development Host, and runs its SWTBot tests with the bnd CLI.

### Fixed
- In `java` server mode, output that bnd workspace plugins or extensions print to `System.out` no longer breaks the language-server connection ("Header must provide a Content-Length property"). Stray output is logged to the **bnd Language Server** output channel and the protocol stream is re-synchronized.
- The Effective properties view no longer re-evaluates continuously when a Git repository is open. Dependency watchers now react only to real file changes of the dependency files, not to Git quick-diff (`git:`) resource events.

## 0.24.0

### Added
- Property-conflict diagnostics with quick fixes in `java` server mode: duplicate definitions and `-include` shadowing of merged-property keys are reported from the unsaved editor text following the bnd `-propertyconflicts` policy. Quick fixes rename a merge-capable key to a unique `key.<suffix>` or remove the conflicting definition.
- Quick fixes to remove an invalid `Bundle-Activator` header and to change `Bundle-Version` to the version suggested by baselining, keeping a macro qualifier.

### Changed
- Update the bundled `biz.aQute.bnd.lsp.jar` to the language server rebased on current bnd master (includes `-propertyconflicts`, `resolution:=conditional`, JUnit 6 tester, and P2 repository cache support from upstream).

## 0.23.5

### Changed
- Integrate repository JAR Viewer activation and context actions with workspace wizards, deleted-workspace cleanup, and launch preparation updates.

## 0.23.4

### Fixed
- Build workspace projects referenced by a `.bndrun`'s `-runbundles` when the user confirms a build, so missing project-generated bundle JARs are available before launch retry.

## 0.23.3

### Changed
- Validate launch bundles without building first. Ask before building workspace projects when required bundle files are missing; `buildBeforeLaunch` still supports explicit `true`/`false` behavior.

## 0.23.2

### Changed
- Show workspace creation wizards in the bnd Explorer when a VS Code folder is open but no bnd workspace is found, instead of showing the ordinary filesystem tree.

## 0.23.1

### Fixed
- Close deleted bnd workspaces without starting replacement remote-workspace servers, preventing `cnf/cache/remotews` port files from reappearing.

## 0.23.0

### Added
- **Open Template** in workspace and fragment confirmation dialogs opens the selected source for inspection, then returns to the trust and overwrite confirmation. Multiple sources offer a chooser.

## 0.22.4

### Fixed
- Clear deleted workspaces and stale repository nodes without reporting missing-workspace errors. The bnd Explorer also handles deleted directories without failing to load its tree.
- Remove deleted files and folders from Resolution selections and discard pending selections that could restore deleted resources.

## 0.22.3

### Fixed
- Bundle bnd's embedded repository in the Java language server so the built-in `bnd-cache` repository can populate instead of remaining empty and reporting a missing classpath resource.

## 0.22.2

### Changed
- Workspace and fragment wizards create directly after one trust/overwrite warning, without generated-file previews or a staged workspace directory. Unsaved-file checks, path validation, unrelated-file preservation and rollback remain enabled.

## 0.22.1

### Added
- Open repository artifacts in the bnd JAR Viewer by activating a bundle (newest version) or a specific version; add an **Open in bnd JAR Viewer** context action.

### Fixed
- **Create New Workspace From Template** defaults to `bndtools/bndtools.workspace.min`, matching the Eclipse workspace template wizard, instead of listing workspace fragments. Workspace templates support GitHub repository and ZIP locations; fragment catalogs stay separate and legacy fragment settings no longer affect workspace creation.

## 0.22.0

### Added
- Separate **Create New Workspace From Template**, **Add Fragment to (New) Workspace**, and **Import Existing Workspace** wizards in the empty-folder bnd Activity Bar view.
- Independent workspace/fragment catalog settings and commands to add custom template index URLs to User settings.
- Fragment application to existing workspaces with previewed file updates, append support, changed-file checks and rollback; unrelated files are preserved.

### Changed
- Creation uses the current VS Code folder directly, or selects and opens a destination directory when no folder is open. Current templates/fragments are shown immediately, without catalog or archive-mode prompts.

## 0.21.0

### Added
- **bnd: Create Workspace...** selects composable workspace fragments from upstream or custom catalogs, confirms source trust, previews generated files, and creates a new/empty workspace through the Java server. Existing-workspace updates and project templates remain unsupported.
- **bnd: Import Workspace...** validates an existing bnd root and opens it in the current/new window or adds it to a multi-root workspace. Import preserves existing files and does not build or evaluate bnd configuration.

## 0.20.4

### Fixed
- Allow `.bndrun` files with the exact `-standalone` instruction to launch outside a bnd workspace. Workspace-bound `.bndrun` files and `bnd.bnd` projects still require one.

## 0.20.3

### Fixed
- **Run OSGi** in a terminal no longer fails with "Specified launch file ... was not found". The debug session ends right after spawning the JVM, so the generated `launch*.properties` file is now kept until the same target is launched again or the language server shuts down.

## 0.20.2

### Changed
- Hide CLI palette commands by default, including before extension activation. The visibility toggle remains available; saved choices and explicit settings are preserved.

## 0.20.1

### Fixed
- Persist CLI palette visibility in extension global storage instead of editing User settings, so invalid or unwritable settings do not block the toggle. Restore visibility on activation; `bnd.cli.showCommands` remains the initial default before the first toggle.

## 0.20.0

### Added
- **bnd-cli: Toggle CLI Commands in Command Palette** saves the User preference `bnd.cli.showCommands` (default `true`) to show or hide all other CLI palette entries. The toggle remains available; context menus and command execution are unchanged.

### Changed
- CLI commands use the `bnd-cli:` palette prefix; language-server and other extension actions use `bnd:`. Command IDs remain unchanged.

## 0.19.5

### Fixed
- Show launch/debug actions for `.bndrun` and `bnd.bnd` files in the bnd Explorer using the selected tree item's context, not editor resource keys. Apply the same fix to Effective, Resolution, and JAR actions while preserving standard file actions.

## 0.19.4

### Fixed
- Crop the bnd Activity Bar icon to its artwork and use a theme-aware, visible stroke.

## 0.19.3

### Fixed
- Use the current `media/bndtools.svg` for the bnd Activity Bar container after removing the former dedicated icon.

## 0.19.2

### Fixed
- Java language server document symbols use source line lengths and key offsets, fixing `selectionRange must be contained in fullRange` for short or empty header values and correcting indented header selections.
- Add real Java LanguageClient regression coverage for symbol conversion with LF and CRLF documents and multiline headers.

## 0.19.1

### Fixed
- Preserve repository browsing, bnd Explorer, JAR Viewer, Resolution, launch/debug, and Effective features when merging current `main`.
- Include the Windows `.bndrun` URI fix and its regression test alongside the feature branch's manifest tests.

### Changed
- Integrate `main` dependency updates: Mocha 12.0.3 and `@types/node` 26.6.4.

## 0.19.0

### Added
- The bnd Explorer offers the built-in Explorer's context menu and keys: New File/Folder, Open to the Side, Open With, Reveal in File Explorer, Open in Integrated Terminal, Find in Folder, Cut/Copy/Paste, Copy Path/Relative Path, Rename, Delete, and compare. Drag and drop moves files inside the tree and copies dropped external files.
- Open Effective and Open Effective to Side on `.bnd`/`.bndrun` files in the bnd Explorer.

### Changed
- Selecting repository bundles or versions replaces Resolution's analyzed resources; unversioned bundles use the newest listed version. Drag-and-drop and **Analyze in Resolution View** append resources instead. Resource choices persist per workspace.
- Document the Resolution analysis limit of 100 saved resources, first-sub-builder behavior for `bnd.bnd`, and capability matching rather than full OSGi resolution.
- Document **Java: Reload Projects** and `java.configuration.updateBuildConfiguration` for native bnd classpath refreshes.

## 0.18.3

### Fixed
- **Bnd: Run/Debug OSGi Framework** and **Run/Debug OSGi Tests** no longer require an active `.bndrun` or `bnd.bnd` editor. From any other editor they show a searchable list of the workspace's `.bndrun` and `bnd.bnd` files.

### Added
- Run and Debug actions in the context menu of `.bndrun` and `bnd.bnd` files in the bnd Explorer view.

## 0.18.2

### Fixed
- Register the Resolution Panel view as a webview so its provider displays content, and label the Panel container **Resolution**.
- Accept drag-and-drop of repository bundle versions into the Resolution view for requirement/capability analysis.

## 0.18.1

### Changed
- Use the dedicated `media/bndtools-activity.svg` icon for the bnd Activity Bar container.

## 0.18.0

### Added
- **Resolution** Panel view, porting the bndtools Resolution View's side-by-side OSGi requirements and capabilities analysis for selected `.bnd` files, JARs, and repository versions.
- Wildcard/multi-term filtering, optional and unresolved requirement filters, copyable row details, and resource add/remove actions.
- Java LSP command `bnd.resolution.analyze` returns structured resource requirements, capabilities, and matches without modifying source files.

## 0.17.0

### Added
- **bnd JAR Viewer**, a port of the bndtools Eclipse JAR editor and the default editor for `.jar` files. The **Tree** page lists the archive entries, selects `feature.xml` or `META-INF/MANIFEST.MF` initially, and shows the selected entry as text or hex (Auto/Text/Binary (hex)), with a text encoding choice, size, last modified time and the 1,000,000-byte read limit. Double-click an entry to open it read-only in an editor (`bnd-jar:` scheme). The **Print** page shows the full `bnd print` report from the Java language server.
- **Open with bnd JAR Viewer** in the Explorer and bnd Explorer context menus for `.jar` files.

### Changed
- Bundled Java language server adds `bnd.jar.printText`, which returns the bndtools JAR editor print report (all `JarPrinter` options).

## 0.16.0

### Added
- Independent read-only Explorer above Repositories in the bnd Activity Bar container, with multi-root browsing, native file icons, file opening, refresh/collapse, relative-path copying, native Explorer reveal and file dragging.
- `bnd.explorer.exclude` controls hidden file/folder names independently of the built-in Explorer. User-customized view ordering remains preserved.

## 0.15.0

### Added
- **bnd** Activity Bar container with a **Repositories** view, a port of the bndtools Eclipse Repositories view. It shows one root per bnd workspace (`cnf/build.bnd`), with the Workspace repository (projects and their bundles), plugin repositories, bundles, versions, and P2 features with their included and required items.
- View actions: filter by bundle symbolic name, advanced requirement search (package, service, or any namespace and LDAP filter), refresh, collapse all, and toggle offline mode.
- Item actions: add JARs to writable repositories (also by dropping files on a repository), download remote content, copy the bundle symbolic name, version, or bnd entry, reveal the JAR, show the manifest, and run repository-specific `Actionable` actions.
- Drag bundles or versions into a bnd editor to insert `bsn;version=...` entries.
- Walkthrough step **Browse Repositories**.

### Changed
- Bundled Java language server adds `bnd.repositories.*` commands and `bnd.workspace.offline`. All of them require workspace trust.

## 0.14.0

### Added
- A bundled headless JDT LS adapter imports bnd Java projects natively, ahead of Gradle, with source/test roots, separate outputs, compiler/JRE settings and resolved build/test dependencies. Requires Red Hat Java 1.56 or later and Java 21 or later for JDT LS.
- Native classpath refresh for `.bnd` and `.mvn` changes, including workspace configuration under `cnf`.
- Debugger source paths for launched workspace bundles, with optional `sourcePaths` and `projectName` launch overrides.
- `npm run test:jdtls` validates import and live classpath refresh in an isolated real JDT LS.

## 0.13.1

### Fixed
- Launch cleanup and Effective properties requests use the typed LSP execute-command request so an omitted cancellation token does not become an extra JSON-RPC parameter rejected by the Java server.

## 0.13.0

### Added
- Run and debug `.bndrun` files, bnd projects, and OSGi tests through VS Code's Run and Debug facility. A new `bnd` debug type asks the Java language server to prepare the launch (`bnd.launch.prepare`) and hands it to Debugger for Java; `bnd.launch.dispose` cleans up when the session ends.
- Run/Debug CodeLens (`bnd.launch.codeLens`), editor title run menu, Explorer context menu, and commands **Bnd: Run OSGi Framework**, **Bnd: Debug OSGi Framework**, **Bnd: Run OSGi Tests (Launch)**, **Bnd: Debug OSGi Tests**.
- `launch.json` snippets and dynamic configurations for all `.bndrun` files and test projects.
- Walkthrough step **Run and Debug OSGi Frameworks**.

### Changed
- Bundled Java language server adds `bnd.launch.prepare` and `bnd.launch.dispose`, and resolves the project for files inside a project directory (fixes **Build Project (LSP)** on `bnd.bnd`).

## 0.12.0

### Added
- **Bnd: Select Language Server JAR...** chooses the Java language server JAR: bundled, release (Maven Central), snapshot (bndtools Artifactory), custom https URL, or local file.
- Settings `bnd.server.jarSource`, `bnd.server.jarVersion` (`latest` follows new versions), `bnd.server.jarUrl`, and `bnd.server.jarSha256` (machine-scoped).
- Downloaded language server JARs are verified (`.sha1` for repository downloads, optional SHA-256 for custom URLs), cached in global storage, and fetched in the background while the bundled JAR keeps the server available.

### Fixed
- A configured but missing `bnd.server.jar` now produces a warning instead of silently using the bundled JAR.
- Several language server setting changes in a row trigger a single restart.

### Improved
- CI runs the full extension test suite on Java 17 under Xvfb, against the bnd `fea-bnd-ls` sources and a checksum-verified bnd 7.4.0 CLI JAR, before packaging.

## 0.11.3

### Changed
- Dependencies: `vscode-languageclient` 10.1.2, `vscode-languageserver` 10.1.2, `vscode-languageserver-textdocument` 1.0.15, `@types/node` 26.6.3, `@vscode/test-electron` 3.1.0, TypeScript 7.0.2.
- The **bnd Language Server** output channel is a log channel (required by `vscode-languageclient` 10); server stderr appears as error entries.

## 0.11.1

### Improved
- Extension client and fallback language server are bundled with esbuild; the VSIX shrinks from about 1,290 files to 25 and the Marketplace bundling warning is resolved.
- CI and release workflows pin the `ubuntu-24.04` runner instead of `ubuntu-latest`, ahead of the Ubuntu 26 label migration.
- Release workflow names the GitHub Release `bnd v<version>`, attaches `bnd-<version>.vsix` for download, and fails when no VSIX is produced; install docs point to GitHub Releases.

## Unreleased

### Added
- Optional **Bnd Effective** file editor with side-by-side display, expanded and merged properties, provenance navigation, filtering, and generated read-only source.
- Java LSP effective-property snapshots for unsaved current-file changes, with trust enforcement and saved-dependency refresh.
- Support for selecting the bnd language server startup mode via `bnd.server.mode`.
- New Java-based, Node-based, and socket-based server startup paths.
- Explicit configuration for `bnd.server.jar`, `bnd.server.javaExecutable`, `bnd.server.jvmArgs`, and `bnd.server.socketPort`.
- Fallback behavior when the bundled language server JAR is missing: the extension warns and continues with the Node server.
- Restart command for the language server from the Command Palette.
- LSP-backed helper commands for resolving `.bndrun` files, building projects, and expanding macro expressions.

### Improved
- Better environment compatibility for users who run the extension with custom Java installations or custom local server environments.
- More transparent startup diagnostics when the Java LSP JAR is absent or not usable.
- Clearer command and configuration documentation in the extension walkthroughs and installation guide.

### Fixed
- Server startup is now resilient when no bundled JAR is available.
- Language-server configuration is easier to override without editing code.

## Validation

Validation for 0.19.0 on 2026-10-06: the extension and TypeScript server compile successfully. All 102 VS Code extension tests pass, including CLI execution, upstream command parity, real Java LSP repository/JAR/Resolution round-trips, and the Effective editor/source workflow. No tests were skipped.

Evidence from the latest run:

- `npm run compile:all` completed successfully.
- `npm run compile:tests` completed successfully through `npm test`'s pretest step.
- `npm test` completed with 102 passing tests and `BND_SOURCE_REPO` pointing to the upstream `fea-bnd-ls` worktree. VS Code paths were excluded from the test command's `PATH` to use an isolated downloaded test host instead of the running editor.
- `./gradlew :biz.aQute.bnd.lsp:test :biz.aQute.bnd.lsp:jar` passed in the upstream worktree. The bundled and generated Java LSP JARs have identical SHA-256 hashes.
- This automated run does not replace the manual view, launch/debug, and native JDT LS checks in `CHECKLIST.md` and `DEV.md`.

## Notes for Release

This update is primarily a reliability and configuration pass for the bnd language server. It makes the extension easier to run across different Java setups and more resilient in environments where only the Node-based server is available.
