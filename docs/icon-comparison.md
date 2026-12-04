# Icon Comparison: VS Code Extension and Eclipse bndtools

Checked on 2026-10-21 against the extension checkout and the nearby bnd source checkout. This compares implementation and purpose; similar labels do not mean the icons are visually identical.

## Checkout Locations

| Repository | Relative location from extension root | Current checkout |
|---|---|---|
| VS Code extension | `.` | `peterkir/vscode-bnd-plugin` |
| bnd source, including Eclipse bndtools | `../../bndtools/bnd.wt/fea-bnd-ls` | branch `fea-bnd-ls`, based on upstream `master` commit `cf0ac2ca` |

The relative paths assume both repositories are under the same `github.com` directory. `BND_LSP_WORKSPACE` can override the bnd path in local scripts.

## At a Glance

| Concern | VS Code extension | Eclipse bndtools |
|---|---|---|
| Product identity | Marketplace icon is [`media/swirl-128.png`](../media/swirl-128.png), selected by `package.json`'s `icon` field. The bnd Activity Bar container, Resolution panel, and Repositories view use [`media/bndtools.svg`](../media/bndtools.svg). | Small Bndtools marks such as `bndtools-logo-16x16.png`, `bndtools-logo-32x32.png`, and `bndtools-logo-64x64.png` live under `bndtools.core/resources/unprocessed/icons/`; `bndtools.core/_plugin.xml` assigns them to Eclipse views and wizards. |
| File explorer | Uses VS Code's built-in `ThemeIcon.Folder` and `ThemeIcon.File` in [`src/bndExplorer.ts`](../src/bndExplorer.ts#L99). | Uses Eclipse shared image constants for standard project/folder/file visuals, with bnd-specific images for bnd resources. |
| Repository tree | Uses VS Code `ThemeIcon` names in [`src/bndRepositories.ts`](../src/bndRepositories.ts#L335): `root-folder`, `warning`, `folder-library`, `cloud`, `repo`, `project`, `package`, `star-full`, `tag`, `extensions`, `folder`, `error`, and `info`. These resolve to VS Code's native icon theme. | `bndtools.core/icons.properties` maps semantic names to packaged images: repositories use `database.png` / `database_link.png`, bundles use `bundle.png`, features use `feature_obj_16x16.png`, and project roots can use Eclipse's shared project image. |
| Status and overlays | Reuses standard `warning`, `error`, and `info` theme icons; no extension-specific status-image set. | Has dedicated status and decoration assets, including `build_status_ok.png`, `build_status_warning.png`, `build_status_error.png`, and GIF overlay images. |
| Webview controls | Uses the `@vscode/codicons` font and stylesheet. Current glyphs include `refresh`, `copy`, `file-code`, `go-to-file`, `chevron-down`, `chevron-right`, `folder-opened`, `folder`, and `file` in the Effective and JAR views. | Uses Eclipse/JFace and workbench image APIs; its packaged catalog also includes action images for search, refresh, download, resolve, add, collapse, and repository connection state. |
| Asset scale and formats | Two local SVG assets, one PNG product icon, VS Code native theme icons, and Codicons. `media/bndtools-activity.svg` has no runtime reference; the manifest points to `media/bndtools.svg`. | `bndtools.core/resources/unprocessed/icons/` contains 153 checked-in image assets at the inspected commit: 106 PNG, 46 GIF, and 1 SVG. The broader bnd source repository has additional images in other bundles. |

## Side-by-Side Icon Inventory

One row per unique icon explicitly used by the extension's manifest and UI code. Codicon SVGs are from the extension's pinned `@vscode/codicons` version; bndtools image files are from the pinned bnd source commit above. Codicons use `currentColor`, which can render black when embedded as standalone images, so each is placed on a white swatch for visibility in dark previews. Eclipse shared images are identified by their platform key because they are not packaged by bndtools. The bndtools column shows the closest role, not necessarily a pixel-identical equivalent.

| UI role | VS Code extension | Eclipse bndtools |
|---|---|---|
| Marketplace identity | ![Marketplace icon](../media/swirl-128.png) `media/swirl-128.png` | ![bndtools logo][bnd-logo-16] `bndtools-logo-16x16.png` |
| Activity Bar and view branding | ![Extension view mark](../media/bndtools.svg) `media/bndtools.svg` | ![bndtools logo][bnd-logo-16] `bndtools-logo-16x16.png` |
| Workspace root | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![root-folder Codicon][codicon-root-folder]</span> `root-folder` | Eclipse shared `IMG_OBJ_PROJECT` |
| Workspace repository | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![folder-library Codicon][codicon-folder-library]</span> `folder-library` | ![repository icon][bnd-database] `database.png`; workspace repository also uses shared `IMG_OBJ_PROJECT` |
| Remote repository | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![cloud Codicon][codicon-cloud]</span> `cloud` | ![remote repository icon][bnd-database-link] `database_link.png` |
| Other repository | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![repo Codicon][codicon-repo]</span> `repo` | ![repository icon][bnd-database] `database.png` |
| Project | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![project Codicon][codicon-project]</span> `project` | Eclipse shared `IMG_OBJ_PROJECT` |
| Bundle | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![package Codicon][codicon-package]</span> `package` | ![bundle icon][bnd-bundle] `bundle.png` |
| Selected/resolved resource | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![star-full Codicon][codicon-star-full]</span> `star-full` | ![match icon][bnd-star-small] `star-small.png` |
| Version | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![tag Codicon][codicon-tag]</span> `tag` | ![version icon][bnd-version-plain] `version-plain.png` |
| Feature | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![extensions Codicon][codicon-extensions]</span> `extensions` | ![feature icon][bnd-feature] `feature_obj_16x16.png` |
| Folder | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![folder Codicon][codicon-folder]</span> `folder`; also `ThemeIcon.Folder` | ![folder icon][bnd-folder] `fldr_obj.gif` / Eclipse shared `IMG_OBJS_FOLDER` |
| Open folder | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![folder-opened Codicon][codicon-folder-opened]</span> `folder-opened` | ![folder icon][bnd-folder] `fldr_obj.gif` |
| File | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![file Codicon][codicon-file]</span> `file`; also `ThemeIcon.File` | ![file icon][bnd-file] `file.png` |
| Warning | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![warning Codicon][codicon-warning]</span> `warning` | ![warning status icon][bnd-warning] `build_status_warning.png` |
| Error | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![error Codicon][codicon-error]</span> `error` | ![error status icon][bnd-error] `build_status_error.png` |
| Information | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![info Codicon][codicon-info]</span> `info` | ![information icon][bnd-information] `information.gif` |
| Refresh | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![refresh Codicon][codicon-refresh]</span> `refresh` | ![refresh icon][bnd-refresh] `arrow_refresh.png` |
| Copy | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![copy Codicon][codicon-copy]</span> `copy` | ![copy icon][bnd-copy] `page_copy.png` |
| Show effective source | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![file-code Codicon][codicon-file-code]</span> `file-code` | ![text file icon][bnd-page-text] `page_white_text.png` |
| Open source or JAR entry | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![go-to-file Codicon][codicon-go-to-file]</span> `go-to-file` | ![text file icon][bnd-page-text] `page_white_text.png` |
| Tree collapse | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![chevron-down Codicon][codicon-chevron-down]</span> `chevron-down` | ![down arrow icon][bnd-arrow-down] `arrow_down.png` |
| Tree expand | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![chevron-right Codicon][codicon-chevron-right]</span> `chevron-right` | No direct equivalent in the compared bndtools registry |
| Empty tree spacer | <span style="display:inline-block;background-color:#fff;border:1px solid #bbb;padding:2px">![blank Codicon][codicon-blank]</span> `blank` | No visible icon; layout-only spacer |

Codicon images are SVGs from [`microsoft/vscode-codicons` v0.0.46-24](https://github.com/microsoft/vscode-codicons/tree/v0.0.46-24/src/icons). bndtools image references below are pinned to source commit `cf0ac2ca`.

[codicon-root-folder]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/root-folder.svg
[codicon-folder-library]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/folder-library.svg
[codicon-cloud]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/cloud.svg
[codicon-repo]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/repo.svg
[codicon-project]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/project.svg
[codicon-package]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/package.svg
[codicon-star-full]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/star-full.svg
[codicon-tag]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/tag.svg
[codicon-extensions]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/extensions.svg
[codicon-folder]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/folder.svg
[codicon-folder-opened]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/folder-opened.svg
[codicon-file]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/file.svg
[codicon-warning]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/warning.svg
[codicon-error]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/error.svg
[codicon-info]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/info.svg
[codicon-refresh]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/refresh.svg
[codicon-copy]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/copy.svg
[codicon-file-code]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/file-code.svg
[codicon-go-to-file]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/go-to-file.svg
[codicon-chevron-down]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/chevron-down.svg
[codicon-chevron-right]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/chevron-right.svg
[codicon-blank]: https://raw.githubusercontent.com/microsoft/vscode-codicons/v0.0.46-24/src/icons/blank.svg
[bnd-logo-16]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/bndtools-logo-16x16.png
[bnd-database]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/database.png
[bnd-database-link]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/database_link.png
[bnd-bundle]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/bundle.png
[bnd-star-small]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/star-small.png
[bnd-version-plain]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/version-plain.png
[bnd-feature]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/feature_obj_16x16.png
[bnd-folder]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/fldr_obj.gif
[bnd-file]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/file.png
[bnd-warning]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/build_status_warning.png
[bnd-error]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/build_status_error.png
[bnd-information]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/information.gif
[bnd-refresh]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/arrow_refresh.png
[bnd-copy]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/page_copy.png
[bnd-page-text]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/page_white_text.png
[bnd-arrow-down]: https://raw.githubusercontent.com/bndtools/bnd/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/resources/unprocessed/icons/arrow_down.png

## Main Difference

The extension delegates functional UI icon rendering to VS Code, so file, repository, status, and action symbols can follow the user's active icon theme. Its custom artwork is primarily product branding. Eclipse bndtools packages and names its own UI images, registering many through `icons.properties` and assigning others directly in Eclipse `plugin.xml` extension declarations.

The closest semantic parallels are not one-to-one mappings: for example, the extension's `package` theme icon represents a bundle in its repository tree, while bndtools uses its dedicated `bundle.png`. Treat these as equivalent UI roles, not shared artwork or guaranteed visual matches.

## Source References

- Extension manifest and branded icon declarations: [`package.json`](../package.json#L8) and [`package.json`](../package.json#L71).
- Extension tree icon assignments: [`src/bndExplorer.ts`](../src/bndExplorer.ts#L99) and [`src/bndRepositories.ts`](../src/bndRepositories.ts#L335).
- Extension Codicon markup: [`src/effectiveProperties.ts`](../src/effectiveProperties.ts#L332), [`src/jarViewer.ts`](../src/jarViewer.ts#L366), and [`media/jarViewer.js`](../media/jarViewer.js#L74).
- bndtools symbolic icon map: [`bndtools.core/icons.properties` on GitHub](https://github.com/bndtools/bnd/blob/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/icons.properties).
- bndtools Eclipse extension declarations: [`bndtools.core/_plugin.xml` on GitHub](https://github.com/bndtools/bnd/blob/cf0ac2ca490c9ab77363caf5db19eeadba8c54a4/bndtools.core/_plugin.xml).
- Local bndtools icon assets: `../../bndtools/bnd.wt/fea-bnd-ls/bndtools.core/resources/unprocessed/icons/`.