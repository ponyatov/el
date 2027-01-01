# TOE Helper — минимальное расширение VS Code на TypeScript

Каркас расширения с одной командой `toeHelper.helloWorld`.

## Структура

```
vscode-extension/
├── package.json          # манифест расширения (точка входа, команды, зависимости)
├── tsconfig.json         # настройки компилятора TypeScript
├── src/extension.ts      # точка входа: activate() / deactivate()
└── .vscode/              # конфигурация отладки расширения
    ├── launch.json       # запуск Extension Host (F5)
    └── tasks.json        # фоновая сборка tsc --watch
```

## Сборка и запуск

```bash
cd vscode-extension
npm install       # установка @types/vscode, typescript
npm run compile   # однократная сборка в out/
npm run watch     # сборка в режиме наблюдения
```

Отладка: откройте каталог [`vscode-extension/`](vscode-extension) в VS Code
и нажмите `F5` — откроется новое окно Extension Host. Выполните команду
`TOE: Hello World` через палитру команд (`Ctrl+Shift+P`).

## Упаковка

```bash
npx @vscode/vsce package   # создаст .vsix
```
