# `toe` 0.0.1
## поддержка форматов Qucs/SPICE
### Теоретические основы электротехники

Расширение привязывает файлы `.sch` (Qucs-S) к языку `sch`, а файлы `.cir`
(SPICE netlist) к языку `cir`, подсвечивает их синтаксис и проверяет грамматику
сгенерированными ANTLR4-парсерами.

## Возможности

- **Язык `sch`** — файлы `*.sch` открываются как Qucs-S Schematic.
- **Язык `cir`** — файлы `*.cir` открываются как SPICE Netlist.
- **Подсветка синтаксиса** — TextMate-грамматики
  [`syntax/sch.tmLanguage.json`](syntax/sch.tmLanguage.json) и
  [`syntax/cir.tmLanguage.json`](syntax/cir.tmLanguage.json).
- **Проверка синтаксиса** — при открытии/изменении `.sch`/`.cir`-файла он
  разбирается парсером из грамматики [`src/sch/sch.g4`](src/sch/sch.g4) или
  [`src/cir/cir.g4`](src/cir/cir.g4); ошибки показываются в панели **Problems**.
- **Панель Outline** — дерево символов для `.sch` (секции/компоненты/провода)
  и `.cir` (комментарии/директивы/элементы).
- **Команды**:
  - `TOE: Hello World` — демонстрационная команда;
  - `TOE: Check .sch syntax` — повторно проверить синтаксис активного файла;
  - `TOE: Check .cir syntax` — повторно проверить синтаксис активного файла.

## Структура

```
vscode/
├── package.json                  # манифест расширения (языки, команды, зависимости)
├── tsconfig.json                 # настройки компилятора TypeScript
├── syntax/
│   ├── sch.language-configuration.json   # скобки, автозакрытие, word pattern (.sch)
│   ├── cir.language-configuration.json   # скобки, автозакрытие, word pattern (.cir)
│   ├── sch.tmLanguage.json               # TextMate-грамматика (подсветка .sch)
│   └── cir.tmLanguage.json               # TextMate-грамматика (подсветка .cir)
├── src/
│   ├── extension.ts              # activate() / deactivate(), диагностики
│   ├── sch/
│   │   ├── sch.g4                # грамматика ANTLR4 (.sch)
│   │   └── sch*.ts               # генерируется из sch.g4 (npm run antlr)
│   ├── cir/
│   │   ├── cir.g4                # грамматика ANTLR4 (.cir)
│   │   └── cir*.ts               # генерируется из cir.g4 (npm run antlr)
│   └── test/
│       ├── controller.ts         # контроллер тестов (панель Testing)
│       ├── runTest.ts            # CLI-заглушка (тесты идут из Testing)
│       └── suite/
│           ├── index.ts          # Mocha-раннер
│           └── extension.test.ts # тесты расширения
├── test/                         # фикстуры для тестов (.sch/.cir/.sym)
│   ├── sch/
│   ├── cir/
│   └── sym/
└── .vscode/                      # конфигурация отладки расширения
    ├── launch.json               # запуск Extension Host (F5)
    └── tasks.json                # генерация парсера + фоновая сборка tsc --watch
```

## Сборка и запуск

```bash
cd vscode
npm install       # установка @types/vscode, typescript, antlr4ts, antlr4ts-cli
npm run antlr     # генерация парсеров: src/{sch,cir}/*.g4 -> src/{sch,cir}/*.ts
npm run compile   # генерация парсеров + однократная сборка в out/
npm run watch     # сборка в режиме наблюдения
```

### Генерация парсеров ANTLR4

Грамматики [`src/sch/sch.g4`](src/sch/sch.g4) и
[`src/cir/cir.g4`](src/cir/cir.g4) транслируются в TypeScript командой
[`antlr4ts`](https://github.com/tunnelvisionlabs/antlr4ts):

```bash
npm run antlr
# эквивалентно:
# antlr4ts -visitor -o . src/sch/sch.g4 && antlr4ts -visitor -o . src/cir/cir.g4
```

Результат (`schLexer.ts`, `schParser.ts`, ... и `cirLexer.ts`, `cirParser.ts`,
...) создаётся в каталогах `src/sch/` и `src/cir/` и компилируется вместе с
остальным кодом. Сгенерированные файлы не хранятся в репозитории (см.
`.gitignore`). Для генерации требуется установленная Java (JRE 8+).

### Как работает проверка

[`extension.ts`](src/extension.ts) активируется по событиям `onLanguage:sch` и
`onLanguage:cir`, создаёт `DiagnosticCollection` и на каждый открытый/изменённый
`.sch`/`.cir`-документ запускает соответствующие лексер и парсер. Сообщения об
ошибках из `ANTLRErrorListener` преобразуются в диагностики VS Code и
отображаются в **Problems**.

## Тестирование

Тесты расширения написаны на [Mocha](https://mochajs.org/)
([`src/test/suite/extension.test.ts`](src/test/suite/extension.test.ts)) и
интегрированы с панелью **Testing** (Test Explorer) VS Code через
[`src/test/controller.ts`](src/test/controller.ts). Контроллер тестов
регистрируется в [`extension.ts`](src/extension.ts) и выполняет тесты **прямо в
текущем окне VS Code** — без скачивания VS Code и без запуска отдельного
Extension Development Host.

Как запускать:

1. Соберите проект: `npm run compile`.
2. Откройте панель **Testing** (иконка колбы на Activity Bar).
3. В дереве **TOE** выберите набор или отдельный тест и нажмите ▶ (Run).

```bash
npm run compile   # сборка (antlr + tsc) — тесты появляются в панели Testing
npm test          # только напоминает, где запускать тесты (ничего не скачивает)
```

Фикстуры (`.sch`/`.cir`/`.sym`) находятся в каталоге [`test/`](test/). Тесты
выполняются в процессе текущего Extension Host, поэтому сеть не требуется.

> Требуется Node.js 18+; версия `mocha` зафиксирована совместимой с Node 18.

## Отладка

Откройте каталог [`vscode/`](vscode/) в VS Code и нажмите `F5` — откроется новое
окно Extension Host. Откройте любой `.sch`-файл (например,
[`../lib/hello/hello.sch`](../lib/hello/hello.sch)) или `.cir`-файл и проверьте
подсветку и панель Problems.

## Упаковка

```bash
npx @vscode/vsce package   # создаст .vsix
```
