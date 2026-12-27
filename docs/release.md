## skill-healthcheck 2.1.0

Run `skill-healthcheck audit .agents/skills --html > review.html` in a UTF-8 shell. Open the report locally for severity filters, repair advice and baseline comparisons. Reports include relative filenames. No scripts or network access are required.

- Check invocation policy, local references, support files, and optional portability rules.
- Use `ls --local-only` or `/skill-healthcheck audit` in dsh for workspace review.
- Use `--sarif-prefix` for repository-relative code scanning results.
- Refresh old snapshots from a trusted checkout for support-file comparisons. Some scans now report issues that 2.0 missed.

Install both verified archives with `npm install ./skill-healthcheck-2.1.0.tgz ./dsh-skill-healthcheck-2.1.0.tgz`. Requires Node.js 22.19 or newer.

### 中文

新增离线审核页、按严重度筛选、已修复项、配套文件变化和跨宿主规范检查。旧快照仍可读，首次升级请从可信版本重新生成快照，以补齐配套文件记录。分享前检查相对路径。[使用指南](https://github.com/lijiaqi-AI-Product-Manager/skill-healthcheck/blob/v2.1.0/docs/audit.md)
