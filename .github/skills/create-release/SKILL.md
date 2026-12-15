---
name: create-release
description: Create a release of the bnd VS Code extension and publish it to the VS Code Marketplace (klibio.bnd) by tagging validated main. Use when asked to release, publish to the marketplace, cut a version, or tag a release.
---

# Create a release (tag to Marketplace)

Source of truth: `DEV.md` section 6 (Publishing), `CHECKLIST.md`, `.github/workflows/release.yml`, `scripts/release.mjs`. Publishing is irreversible (Marketplace rejects reused versions): confirm with the user before pushing the tag.

Never add AI co-author trailers to commits; keep `Signed-off-by`.

## 1. Preconditions

1. `git fetch origin --tags`; work on a clean tree.
2. `main` is the commit to release and its CI push run is green:
   `gh run list --workflow ci.yml --branch main --event push --commit "$(git rev-parse origin/main)" -L 3`.
   Pushing/merging to `main` only publishes a Marketplace pre-release, never a release.
3. `package.json` and `package-lock.json` hold the same version `X.Y.Z`, above every `v*` tag and every version on the Marketplace (pre-releases included; they are `major.(minor+1).<run>`, so the release version must be higher than the newest pre-release).
4. `CHANGELOG.md` has a section headed exactly `## X.Y.Z` (no `(Unreleased)` suffix).
5. `server/bundled-jars.json` points at `bndtools/bnd` (not a fork). If it points at a fork branch whose PR is merged upstream, re-sync: run the watchdog (`gh workflow run bnd-watchdog.yml -f force=true`). If its PR step fails ("GitHub Actions is not permitted to create pull requests") the `bnd-sync/<sha>` branch is still pushed: take its JARs and lock (`git checkout origin/bnd-sync/<sha> -- server/biz.aQute.bnd.lsp.jar server/jdtls/org.bndtools.jdtls.adapter.jar server/bundled-jars.json`) onto a new branch from `main`.

If any precondition needs a change, do it on a branch: bump with `npm version X.Y.Z --no-git-tag-version`, update CHANGELOG/docs, `git commit -s`, push, `gh pr create --base main`, wait for green PR CI, `gh pr merge --squash --delete-branch`, `git switch main && git pull --ff-only origin main`, and wait for the green push CI run of that exact commit. Repeat the packaged smoke test (`bash scripts/try-ci-vsix.sh <run-id> <sample-workspace>`) when behavior changed.

## 2. Tag and gate

```bash
git switch main && git pull --ff-only origin main
git status --short            # must be empty
VERSION="$(node -p "require('./package.json').version")"
git tag -a "v$VERSION" -m "Release v$VERSION" HEAD
npm run release:check -- "v$VERSION"   # all gates must pass
```

On a gate failure delete the local tag (`git tag -d "v$VERSION"`), fix through a PR, start again. Never tag a failing commit.

## 3. Publish

```bash
git push origin "v$VERSION"
gh run list --workflow release.yml --limit 3
gh run watch <RELEASE_RUN_ID> --exit-status
```

The Release workflow validates the tag, runs the full CI, creates the GitHub Release (VSIX + sha256) and runs `vsce publish` with the `VSCE_PAT` secret. Re-publish for an existing tag: `gh workflow run release.yml -f tag=vX.Y.Z -f publish=true`.

## 4. Verify

```bash
gh release view "v$VERSION"
npx @vscode/vsce show klibio.bnd | head -20     # version must equal X.Y.Z
```

Report run URL, release URL and Marketplace version. Marketplace propagation can take minutes. The release badge updates on the next push to `main`.
