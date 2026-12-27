# Reviewing a skills folder

An audit works on a specific directory that contains skills. Give it `.agents/skills` or `.claude/skills`, for example. A snapshot of your home directory would examine unrelated files and may fail the size limits.

## Review an update

Start with a checkout you trust. Keep the baseline outside the scanned directory.

```sh
skill-healthcheck snapshot .agents/skills --dialect codex > approved.json
```

Make your changes or switch to the proposed checkout, then run the same dialect against the same relative directory.

```sh
skill-healthcheck audit .agents/skills --baseline approved.json
skill-healthcheck audit .agents/skills --baseline approved.json --new-only --fail-on warning --json
skill-healthcheck audit .agents/skills --baseline approved.json --sarif > review.sarif
```

Select `--dialect claude-code` or `--dialect dsh` for other layouts. The default is `codex`. With `--cwd <dir>`, both input paths are relative to that directory. On Windows use a UTF-8 terminal such as PowerShell 7. Keep an approved baseline in a protected branch or a read-only artifact. Comparing two files from the same unreviewed change does not establish trust.

## What the command checks

| Level | Examples | What to do |
| --- | --- | --- |
| error | Missing or ill-formed manifest fields, duplicate names, removed or renamed skills, no skills found | Check discovery and references first. A moved file appears as a removal and an addition. |
| warning | Trigger or invocation change, a script added, modified or removed, description taken from the body | Review the change before running the skill. |
| note | New skill, changed instructions or metadata, manual-only invocation | Check whether the change matches the intended task. |

A direct `audit` without a baseline checks local structure. With a baseline it also reports additions, removals and edits. Summary counts are per manifest file. Findings are per rule, so one skill can have several. `--new-only` affects the exit decision and keeps existing findings visible. An existing issue is matched by relative path and diagnostic code. An empty scan always produces an error-level finding.

The default `--fail-on error` returns 1 for errors. `warning` includes errors, `note` includes every finding, and `never` still fails for invalid input or scanner failures. Usage and baseline errors return 2. An incomplete scan or unexpected runtime error returns 3. Snapshot creation records diagnostics without enforcing a policy.

## Data and limits

- Snapshot schema `skill-healthcheck/1`. The report schema is `skill-healthcheck/audit/1`. SARIF 2.1.0 artifact paths are relative to the scanned root. Set the analysis base accordingly or specify `--sarif-prefix .agents/skills` to locate results from the repository root.
- Files are read locally. No sessions, Git operations, registries, model requests, journal writes, or script execution. Relative filenames can still identify an internal project. Digests can be matched against known text. Review reports before sharing.
- Manifests use decoded UTF-8 with CRLF normalized. Script digests cover raw bytes, including line endings. The same byte-level comparison covers files under `references/`, `assets/`, `agents/` and `templates/`. Other folders are outside this comparison. Folder linting cannot prove that a script is safe or that an agent will choose the skill.
- The scanner skips `.git` and `node_modules`. Links, special files, excessive depth, non-portable paths and unreadable inputs stop the scan. Maximum depth 24, 20,000 entries, 4 MiB per hashed input, 64 MiB combined and 16 MiB for a baseline.
- Use `check --local-only` for the current installation. It reads installed manifests and host configuration without session backfill, Git or remote checks, or recording. Ordinary `check --offline` still reads sessions and records local history.

## 中文速查

先在已核对的版本中执行 `snapshot`，把清单放到扫描目录以外。换到候选版本，在同一个相对路径执行 `audit`。两次要指定相同的宿主类型。脚本有改动时，使用 `--fail-on warning` 可以让检查返回非零退出码。已有问题很多时，添加 `--new-only` 可只因新问题拦截，旧问题仍会展示。没有基线时只检查当前目录，无法判断文件是否被删。

只想检查本机安装情况时，使用 `skill-healthcheck check --local-only`。普通离线模式仍会读会话并更新本机历史。清单保留相对路径和摘要，公开分享前请先检查文件名。

## Reading the 2.1 report

```sh
skill-healthcheck audit .agents/skills --baseline approved.json --new-only --html > review.html
skill-healthcheck audit .agents/skills --sarif --sarif-prefix .agents/skills > review.sarif
```

Use a UTF-8 shell. Open the HTML file directly. Arrow keys switch between available filters. Print shows the full list. The decision is computed before filtering. A repaired rule is recorded under `resolved` only when the file is still present. Review relative paths before sharing.

A 2.0 baseline has no resource history. The advisory count `untrackedResources` identifies matched manifests with that gap. Regenerate on the trusted checkout. New resource differences are warnings. The scanner checks ordinary inline Markdown links to local support folders, without following external links. This is a heuristic, not a Markdown renderer. Codex invocation policy is read from `agents/openai.yaml`. An invalid policy is an error.

Add `--portable` on both sides to check declared names, folder names, descriptions and string metadata against a subset of the [Agent Skills specification](https://agentskills.io/specification). Keep the same host dialect. These checks supplement the host parser and cannot certify every client. The library equivalent is `createManifest(directory, dialect, true)`.

Offline icons use [Hugeicons Free 4.5.2](https://www.npmjs.com/package/@hugeicons/core-free-icons/v/4.5.2), MIT. Each HTML export includes the license.
