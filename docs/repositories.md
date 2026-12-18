---
title: Explorer and Repositories
layout: default
permalink: /repositories/
description: The bnd Explorer and the Repositories view - browse Workspace, Maven, OSGi indexed, and P2 repositories, search, and use bundles in your projects.
---

<div class="toc-box" markdown="1">
<p class="toc-title">On this page</p>

* TOC
{:toc}
</div>

The **bnd** icon in the Activity Bar opens a container with two independent views: **Explorer** above **Repositories**. VS Code remembers any order you customize.

## bnd Explorer

The Explorer shows the files of every bnd workspace in your window. While visible, it automatically reveals and selects the active workspace file when opened (for example via Quick Open / <kbd>Cmd</kbd>+<kbd>P</kbd> or <kbd>Ctrl</kbd>+<kbd>P</kbd>) or when switching tabs, keeping focus in the editor and respecting VS Code's `explorer.autoReveal` setting. It offers the actions of VS Code's built-in Explorer, in the same context-menu groups and with the same default keys, and adds bnd actions.

| Action | Notes |
|---|---|
| New File, New Folder | |
| Open to the Side | <kbd>Ctrl</kbd>+<kbd>Enter</kbd> |
| Open With... | choose another editor, for example the JAR Viewer |
| Reveal in File Explorer | <kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>R</kbd> |
| Open in Integrated Terminal, Find in Folder | |
| Cut, Copy, Paste | <kbd>Ctrl</kbd>+<kbd>X</kbd>, <kbd>Ctrl</kbd>+<kbd>C</kbd>, <kbd>Ctrl</kbd>+<kbd>V</kbd>; copies are named `name copy.ext` |
| Copy Path, Copy Relative Path | <kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>C</kbd>, <kbd>Ctrl</kbd>+<kbd>K</kbd> <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Alt</kbd>+<kbd>C</kbd> |
| Rename | <kbd>F2</kbd> |
| Delete | <kbd>Delete</kbd>; moves to the Recycle Bin or Trash |
| Select for Compare, Compare with Selected | |

Dragging moves files inside the tree; files dropped from outside are copied. On matching files the context menu also offers the bnd actions **Resolve Runbundles** (`.bndrun` and `bnd.bnd` with `-runrequires`, directly or through `-include`; also for several selected files), **Run/Debug OSGi** and **Export Run** (`.bndrun`, and `bnd.bnd` with `-runfw` or `-runbundles`), **Run/Debug OSGi tests** (files with `-testpath`), **Build/Clean/Baseline Project** (`.bnd`), **Open Effective** (`.bnd`, `.bndrun`), **Open with bnd JAR Viewer**, **Add to Repository...** (`.jar`), and **Add Resource to Resolution View...**.

**Add to Repository...** copies the selected `.jar` files into a writable repository of the workspace that contains them (or the first open workspace). With several writable repositories you choose the target. The command is also in the Explorer context menu and the editor title menu of `.jar` files.

**Exclusions.** The setting `bnd.explorer.exclude` lists exact file or folder names that are hidden at every level. The default is `.git` and `node_modules`. It is independent of `files.exclude` and takes no glob patterns.

**Filter.** The funnel button in the Explorer title bar (**Show Explorer Filter** / **Hide Explorer Filter**) turns a Search-style filter on and off. While it is on, a **Filter Explorer** section above the tree offers the **files to include** and **files to exclude** boxes of VS Code's Search view, and the tree shows only matching files and the folders that contain them. Hiding the filter shows the whole tree again; the patterns are kept per workspace for the next time.

- Patterns are comma separated globs with Search semantics: `*.bnd` or `epp*/**` match at any depth, `./cnf` is relative to the workspace folder, and a matching folder includes its content. `{a,b}` groups are supported.
- The **Use Exclude Settings** button in the exclude box also applies `files.exclude` and `search.exclude` (on by default). `bnd.explorer.exclude` always applies. Ignore files such as `.gitignore` are not applied, because the VS Code extension API cannot read them; add such folders to the exclude box or to `search.exclude`.
- The section reports the number of matching files. Up to 500 matches start expanded; more matches start collapsed, and at most 10,000 files are listed.
- The tree follows created and deleted files while the filter is on. The section opens compact above the tree; drag its border to resize it.

![bnd Explorer filtered to bnd files of the tester projects, excluding Java files]({{ '/images/explorer-filter.png' | relative_url }})

Context-menu entries that other extensions add to the built-in Explorer are not available here. Use **Reveal in Explorer View** to reach them in the built-in Explorer.

When no bnd workspace is found, the Explorer shows the [workspace wizards]({{ '/workspace-wizards/' | relative_url }}) instead.

## Repositories view

This view is a port of the Bndtools Eclipse **Repositories** view. It lists one root for each bnd workspace, that is for each VS Code workspace folder that contains `cnf/build.bnd`. Each root shows the **Workspace** repository, with its projects and their bundles, followed by the repository plugins configured in `cnf`.

Expand a repository to see bundles, versions, and **Eclipse features** from P2 or OSGi indexed repositories. Features expose included features, included bundles, and requirements directly from the index metadata, so no feature JARs are downloaded.

| Filtered Maven repository | P2 feature with included bundles |
|---|---|
| ![Repositories view filtered to org.apache.felix.gogo* with a version expanded]({{ '/images/repositories.png' | relative_url }}) | ![Eclipse Platform P2 repository showing the org.eclipse.e4.rcp feature and its included bundles]({{ '/images/repositories-p2.png' | relative_url }}) |

The view requires a trusted workspace and the Java language server, because repository plugins run workspace code. Deleting a workspace or its `cnf/build.bnd` clears its tree automatically.

### Standalone `.bndrun` files and pinning

Matching the Bndtools Eclipse Repositories view (`bndtools/bnd#7578`), the view can also show the repositories of standalone `.bndrun` files (files declaring `-standalone` directly or via `-include`, even inside a bnd workspace, or located outside a bnd workspace without a parent `cnf` folder). Standalone roots have no **Workspace** repository and do not inherit the enclosing workspace's repositories.

- Run **Show Repositories (standalone)** from the `.bndrun` editor toolbar, the Explorer / bnd Explorer context menu, or the Command Palette to add and focus a `.bndrun` root in the Repositories view. Use **Close Standalone Repositories** on that root to remove it.
- Use **Pin / Unpin Repositories View** in the view title bar to control editor tracking. The view starts pinned; when unpinned, activating an editor for a standalone `.bndrun` automatically follows its repositories while ignoring other editors.
- Shown standalone `.bndrun` roots and the pin state are restored across reloads.

### Search header

A collapsed **Filter Repositories** header sits above the repository tree; expand it with its arrow or the magnifier button in its title.

- **Filter** (the text box) matches bundle symbolic names as you type. `*` and `?` are wildcards, and the text is matched anywhere in the name. Clear the box to remove the filter. Only repositories that contain matches start expanded; the others stay collapsed.
- **Advanced Search** opens with the chevron in front of the box. The first line then selects **Package**, **Service**, or **Other**, and the fields below depend on the selection: package name and optional version range, service interface name, or namespace and LDAP filter. The search runs while you type or when you press Enter; collapse the chevron to return to the filter.
- **Expand Repositories with Matches** (**+** button) is shown while a filter or Advanced Search is active. It expands the roots and every repository with matches, also after you collapsed them (for example with **Collapse All**), and leaves repositories without matches collapsed.
- Use the **Hide Eclipse Features** / **Show Eclipse Features** (circled **F**, struck through while features are hidden) button in the Filter Repositories header to hide or show Eclipse features in the tree and in search results. Features in the tree use the same circled **F** icon.

![Filter org.apache.felix.gogo* after Collapse All and Expand Repositories with Matches: only Maven Central and Eclipse-4_30-2023-12 are expanded]({{ '/images/repositories-expand.png' | relative_url }})

Advanced Search finds providers of a package, a service, or any namespace and LDAP filter in repositories that implement the OSGi Repository API. Feature results stay expandable, and member tooltips show requirement filters and optional status.

![Advanced Search result for package org.osgi.service.component in range [1.5,2)]({{ '/images/repositories-search.png' | relative_url }})

### Toolbar

| Action | Effect |
|---|---|
| Refresh | Reload all repositories. |
| Collapse All | Collapse the tree. |
| Work Offline / Work Online | Use only cached content or allow remote access. |

### Working with bundles

- **Open in bnd JAR Viewer.** Activating a bundle opens its newest JAR in the [JAR Viewer]({{ '/jar-viewer/' | relative_url }}); activating a version opens exactly that JAR.
- **Reveal JAR File** and **Show Manifest** are on version nodes.
- **Copy Bundle Symbolic Name**, **Copy Version**, and **Copy as bnd Entry** (`bsn;version='1.2.3'`) are on bundle and version nodes.
- **Download Repository Content** fetches a remote repository, bundle, or version into the local cache.
- **Add Bundles to Repository...** adds JAR files to a writable repository. You can also drop JAR files from the Explorer onto it.
- **Repository Actions...** runs actions contributed by repository plugins (the bnd `Actionable` interface).
- **Analyze in Resolution View** (on version nodes) sends the selection to the [Resolution view]({{ '/resolution/' | relative_url }}).
- **Drag and drop** bundles, versions, or features (single or multi-selection) into a bnd editor. The entries are formatted for the instruction under the drop position: `bsn;version=...` for `-buildpath`, `-runbundles`, and similar instructions, and `osgi.identity;filter:='...'` requirements for `-runrequires` and `-runblacklist`. Features are only inserted into those requirement instructions.

### The bnd-cache repository

The built-in `bnd-cache` repository unpacks bnd's embedded bundles into `cnf/cache/<bnd-version>/bnd-cache` when it is accessed. It is separate from HTTP and Maven download caches and needs no workspace build.

### Defining repositories

Repositories are defined with bnd plugins in `cnf/build.bnd` or `cnf/ext/*.bnd` through the [`-plugin`](https://bnd.bndtools.org/instructions/plugin.html) instruction. See the bnd documentation of the [Maven repository plugin](https://bnd.bndtools.org/plugins/maven.html). The workspace wizards add ready-made definitions, for example for the Eclipse Platform P2 sites.
