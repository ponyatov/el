# CodeAssistant
## настройка AI для работы над проектом

- отвечай на русском
- примеры кода на Python
- в ответах запрещено повторять то что уже сказано выше, используй собственные знания (из сети)

## MCP

Конфигурация MCP-серверов хранится в [`.codeassistant/mcp.json`](.codeassistant/mcp.json).
Файл описывает подключения к серверам Model Context Protocol и перечень разрешённых инструментов.

### структура

```json
{
    "mcpServers": {
        "sourcecraft": {
            "type": "streamable-http",
            "url": "https://api.sourcecraft.tech/mcp",
            "disabled": false,
            "headers": {},
            "disabledTools": [],
            "timeout": 60,
            "alwaysAllow": [],
            "enabledTools": []
        }
    }
}
```

### поля

- `mcpServers` — словарь серверов; ключ (`sourcecraft`) — имя сервера
- `type` — транспорт: `streamable-http` (потоковый HTTP), также бывает `stdio`
- `url` — endpoint сервера MCP
- `disabled` — `true` отключает сервер целиком, не удаляя запись
- `headers` — HTTP-заголовки запроса (например, авторизация)
- `disabledTools` — чёрный список: инструменты, отключённые у сервера
- `timeout` — таймаут запроса в секундах
- `alwaysAllow` — инструменты, выполняемые без подтверждения пользователя
- `enabledTools` — белый список инструментов; пустой `[]` отключает все инструменты сервера

### сервер sourcecraft

`sourcecraft` даёт доступ к платформе SourceCraft через MCP:

- **issues** — `ListIssuesAssignedToAuthenticatedUser`, `ListRepositoryIssues`,
  `CreateIssue`, `GetIssue`, `UpdateIssue`, `DeleteIssue`
- **comments** — `CreateIssueComment`, `GetIssueComment`, `UpdateIssueComment`,
  `DeleteIssueComment`, `ListPullRequestComments`, `CreatePullRequestComment`,
  `GetPullRequestComment`, `UpdatePullRequestComment`, `DeletePullRequestComment`
- **labels** — `CreateLabel`, `DeleteLabel`, `GetLabels`, `RemoveLabels`
- **pull requests** — `ListMyPullRequests`, `ListRepositoryPullRequests`,
  `CreatePullRequest`, `GetPullRequest`, `UpdatePullRequest`, `DiscardPullRequest`,
  `PublishPullRequest`, `SetDecision`, `MergePullRequest`, `GetMergeChecks`,
  `ListPullRequestFiles`, `AddLinkedPRs`, `GetLinkedPRs`, `RemoveLinkedPRs`
- **workflows** — `RunWorkflows`, `ListRuns`, `GetRun`, `GetWorkflow`,
  `GetCubeArtifacts`, `GetCubeLogs`

### текущее состояние

Подключён единственный сервер `sourcecraft`. Список `enabledTools` пуст,
поэтому ни один инструмент MCP не активен: сервер оставлен в конфиге, чтобы
включать нужные инструменты точечно.

## автоматический контекст

`.codeassistant/rules/*.md`
