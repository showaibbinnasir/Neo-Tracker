# Releasing NEO Tracker

## How updates reach users

```
code change ──► git push (main) ──► CI: tests
                     │
version bump + tag ──► git push --follow-tags ──► Release workflow (GitHub Actions)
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

1. Add a `## vX.Y.Z` section at the top of `CHANGELOG.md`. It becomes the release notes and is shown in the app's update panel.
2. Run one of:
   ```bash
   npm run release:patch   # 1.1.0 -> 1.1.1  bug fixes
   npm run release:minor   # 1.1.0 -> 1.2.0  new features
   npm run release:major   # 1.1.0 -> 2.0.0  big changes
   ```
   Each one bumps `package.json`, commits, tags `vX.Y.Z` and pushes.
3. Watch **Actions ▸ Release** on GitHub (about 5–8 min). When it is green, the release is live and installed apps see it on their next check.

You can also run the workflow manually from the Actions tab (`workflow_dispatch`). It publishes whatever version `package.json` holds.

## Rules
- The tag must equal `v` + the `package.json` version; the workflow fails otherwise.
- Never reuse a version number. Users compare versions, not dates.
- Releases are published immediately (`releaseType: release`). To stage one, change it to `draft` in `package.json`; draft releases are not visible to the updater.
- The builds are unsigned, so Windows SmartScreen shows "More info ▸ Run anyway" for the installer. Code signing would need a certificate (`CSC_LINK` / `CSC_KEY_PASSWORD` secrets).
