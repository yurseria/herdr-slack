# Agent notes

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/). `.githooks/commit-msg` rejects
anything else; enable it once per clone with `git config core.hooksPath .githooks`.

```
<type>(<scope>)!: <summary>

<body: why, when it isn't obvious>
```

- `type` decides the next version, so pick it by what users of the layout notice:
  - `feat`: new behavior users see (minor). `fix`: a bug users hit (patch).
  - `perf`, `refactor`, `revert`: patch.
  - `docs`, `style`, `test`, `build`, `ci`, `chore`: no release on their own.
  - `!` after the type/scope, or a `BREAKING CHANGE:` footer, when users have to do something (major).
- `scope` (optional): the mod or area, e.g. `slack`, `slack-chat`, `slack-files`, `theme`, `update`, `release`.
- Summary in English, imperative, no trailing period, 72 characters or fewer.
- One logical change per commit. Don't file a user-facing change under `chore`.

## Releases

- Don't edit `version` or `notes` in `mods/slack/version.json` by hand.
- `git push origin main:release` releases, and only when the user asks for it. The Release workflow
  (`.github/workflows/release.yml`) picks the version from the commits since the last `v*` tag, has
  Copilot CLI write the Korean notes (commit subjects if that fails), commits
  `chore(release): vX.Y.Z`, tags it, merges it into `main` and creates the GitHub Release.
- Installs read `version.json` and download the archive from the `release` branch.

## Public repository

- No company names, real names, work email addresses or `/Users/<name>` paths.
- Don't commit `layouts/slack.json` changes that hold someone's open panes, `gpui-kit.d.ts` or `jsconfig.json`.
