# Releasing NEO Tracker

## How updates reach users

```
code change ──► git push (main) ──► CI: tests
                     │
push to main with a NEW version ──► Release workflow (GitHub Actions)
                                                   ├─ tests (Ubuntu)
                                                   ├─ build on windows-latest
                                                   │    NEO-Tracker-Setup-x.y.z.exe   (installer, auto-updatable)
                                                   │    NEO-Tracker-x.y.z-win-portable.zip
                                                   │    latest.yml + .blockmap        (update metadata)
                                                   └─ publish GitHub Release vX.Y.Z (notes from CHANGELOG.md)

App (installed) ──► 6 s after start, or "v1.x.y" button / Help ▸ Check for updates
                    └─ reads latest.yml from the newest release
                       ├─ newer? ─► "Download update" ─► progress ─► "Restart & install"
                       └─ same   ─► "You have the latest version"
App (portable zip) ─► same check via the GitHub API ─► "Open download page"
```

## Cutting a release

1. Bump the version:
   ```bash
   npm run release:patch   # 1.1.0 -> 1.1.1  bug fixes
   npm run release:minor   # 1.1.0 -> 1.2.0  new features
   npm run release:major   # 1.1.0 -> 2.0.0  big changes
   ```
   (or edit `"version"` in `package.json` by hand)
2. Add a `## vX.Y.Z` section at the top of `CHANGELOG.md`. It becomes the release notes and is shown in the app's update panel.
3. Commit and push to `main`. The **Release** workflow sees that `vX.Y.Z` has no release yet, then tests, builds on Windows and publishes it. This takes about 5–8 minutes.
4. A push without a version change runs only the tests. The workflow checks that the release already exists and skips the build.

Alternatives: push a tag `vX.Y.Z` that matches `package.json`, or use **Actions ▸ Release ▸ Run workflow**.

## Rules
- `package.json` is the single source of the version; the release tag `vX.Y.Z` is created from it. A pushed tag must match it.
- Never reuse a version number. Users compare versions, not dates.
- Releases are published immediately (`releaseType: release`). To stage one, change it to `draft` in `package.json`; draft releases are not visible to the updater.
- The builds are unsigned, so Windows SmartScreen shows "More info ▸ Run anyway" for the installer. Code signing would need a certificate (`CSC_LINK` / `CSC_KEY_PASSWORD` secrets).
