## skill-healthcheck 2.0.0

Review changes to a skills directory before updating a working installation. The CLI and DSH plugin ship together at 2.0.0.

- `snapshot` records relative file paths, digests and diagnostic codes. `audit` compares a new checkout with the approved snapshot. It distinguishes trigger changes, instruction edits, renamed or removed skills, and scripts that changed without a manifest edit.
- `check --local-only` skips history, sessions, Git and registry access. The plugin offers `/skill-healthcheck local` and a persistent `localOnly` option.
- Reports now distinguish incomplete checks and isolate findings across agents. A failed scan cannot record a mass removal.
- JSON and SARIF are available for automated reviews. Ordinary terminal output supports English and Chinese.

### Before upgrading

Use Node.js 22.19 or later. A missing or invalid DSH host now fails the check. `record` reports a write failure with exit code 3. Old journals are preserved. Old snapshots are used as migration sources where the scan scope matches.

To try the attached files together, download both tarballs, verify them against `SHA256SUMS`, and run:

```sh
npm install ./skill-healthcheck-2.0.0.tgz ./dsh-skill-healthcheck-2.0.0.tgz
npx --no-install skill-healthcheck check --local-only
```

### 中文

2.0 可以在更新技能前比较目录变化，区分触发条件、指令和脚本改动。用 `check --local-only` 检查本机安装时不会读取会话或写历史。跨宿主误报、目录暂时不可读导致的误删记录、插件未确认兼容却建议升级等问题也已修复。

需要 Node.js 22.19 或更新版本。宿主检查失败时退出码为 1，单独执行 `record` 写入失败时为 3。升级不会删除原有历史记录。
