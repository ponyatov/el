# TOE Helper — расширение VS Code для схем Qucs-S

Расширение привязывает файлы `.sch` (Qucs-S) к языку `sch`, подсвечивает их
синтаксис и проверяет грамматику сгенерированным ANTLR4-парсером.

## Возможности

- **Язык `sch`** — файлы `*.sch` открываются как Qucs-S Schematic
  (`contributes.languages`).
- **Подсветка синтаксиса** — TextMate-грамматика
  [`syntax/sch.tmLanguage.json`](syntax/sch.tmLanguage.json) выделяет заголовок,
  секции и записи.
- **Проверка синтаксиса** — при открытии/изменении `.sch`-файла он разбирается
  парсером из грамматики [`src/sch/sch.g4`](src/sch/sch.g4); ошибки показываются
  в панели **Problems**.
- **Команды**:
  - `TOE: Hello World` — демонстрационная команда;
  - `TOE: Check .sch syntax` — повторно проверить синтаксис активного файла.

## Структура

```
vscode-extension/
├── package.json                  # манифест расширения (язык, команды, зависимости)
├── tsconfig.json                 # настройки компилятора TypeScript
├── syntax/
│   ├── language-configuration.json  # скобки, автозакрытие, word pattern
│   └── sch.tmLanguage.json          # TextMate-грамматика (подсветка)
├── src/
│   ├── extension.ts              # activate() / deactivate(), диагностики
│   └── sch/
│       ├── sch.g4                # грамматика ANTLR4 (исходник)
│       ├── schLexer.ts           # ┐
│       ├── schParser.ts          # ├─ генерируется из sch.g4 (npm run antlr)
│       ├── schListener.ts        # │
│       └── schVisitor.ts         # ┘
└── .vscode/                      # конфигурация отладки расширения
    ├── launch.json               # запуск Extension Host (F5)
    └── tasks.json                # генерация парсера + фоновая сборка tsc --watch
```

## Сборка и запуск

```bash
cd vscode-extension
npm install       # установка @types/vscode, typescript, antlr4ts, antlr4ts-cli
npm run antlr     # генерация парсера: src/sch/sch.g4 -> src/sch/sch*.ts
npm run compile   # генерация парсера + однократная сборка в out/
npm run watch     # сборка в режиме наблюдения
```

### Генерация парсера ANTLR4

Грамматика [`src/sch/sch.g4`](src/sch/sch.g4) транслируется в TypeScript
командой [`antlr4ts`](https://github.com/tunnelvisionlabs/antlr4ts):

```bash
npm run antlr
# эквивалентно:
# antlr4ts -visitor -o . src/sch/sch.g4
```

Результат (`schLexer.ts`, `schParser.ts`, `schListener.ts`, `schVisitor.ts`)
создаётся в каталоге `src/sch/` и компилируется вместе с остальным кодом.
Сгенерированные файлы не хранятся в репозитории (см. `.gitignore`).
Для генерации требуется установленная Java (JRE 8+).

### Как работает проверка

[`extension.ts`](src/extension.ts) активируется по событию `onLanguage:sch`,
создаёт `DiagnosticCollection` и на каждый открытый/изменённый `.sch`-документ
запускает лексер и парсер. Сообщения об ошибках из `ANTLRErrorListener`
преобразуются в диагностики VS Code и отображаются в **Problems**.

## Отладка

Откройте каталог [`vscode-extension/`](vscode-extension) в VS Code и нажмите
`F5` — откроется новое окно Extension Host. Откройте любой `.sch`-файл
(например, [`../lib/hello/hello.sch`](../lib/hello/hello.sch)) и проверьте
подсветку и панель Problems.

## Упаковка

```bash
npx @vscode/vsce package   # создаст .vsix
```
