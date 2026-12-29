# `grammar`
## поддержка синтаксиса файлов грамматик `.grammar`
### компонент расширения VSCode

- регистрирует язык `grammar` по расширению файла `.grammar`;
- обеспечивает подсветку синтаксиса форматов описания грамматик и схем данных;
- обеспечивает переход к определению (Go to Definition) правил и типов;
- образец формата — [`../ved/ved.grammar`](../ved/ved.grammar).

## Структура

- [`package.json`](package.json) — манифест расширения (язык, грамматика, команды)
- [`logo.png`](logo.png) — иконка расширения (256×256 RGBA)
- [`extension.js`](extension.js) — код расширения (`activate` / `deactivate`)
- [`definition.js`](definition.js) — переход к определению (Go to Definition)
- [`syntax/grammar.language-configuration.json`](syntax/grammar.language-configuration.json) — конфигурация языка `grammar` (скобки, комментарии)
- [`syntax/grammar.tmLanguage.json`](syntax/grammar.tmLanguage.json) — TextMate-грамматика (`source.grammar`)
- [`.vscodeignore`](.vscodeignore) — исключения при упаковке
- [`.vscode/launch.json`](.vscode/launch.json) — конфигурация запуска/отладки

## Язык `grammar`

Формат `.grammar` регистрируется по расширению файла `.grammar`. Грамматика
описывает как лексические правила, так и структуру данных (схемы). Подсветка
синхронизирована с образцом [`../ved/ved.grammar`](../ved/ved.grammar) и с
парсером схемы [`../../src/pro.py`](../../src/pro.py):

- `comment.line` — `#` до конца строки, а также `//` до конца строки;
- `string.quoted.raw` — «сырые» строки-регэкспы `r'...'` и `r"..."`;
- `string.quoted` — обычные строки `'...'` и `"..."`;
- `constant.numeric` — числа, в т.ч. с экспонентой `\d+(\.\d+)?[eE][-+]?\d+`;
- `variable.parameter` — ссылки на позиции в правилах перезаписи (`$1`, `$3`);
- `constant.language` — `true` / `false` / `null`;
- `keyword.control` — `option`, `inherit`;
- `entity.name.tag` — имена правил и полей перед `:` (`comment`, `x`, `assign`),
  а также аннотации вида `<yyyymmdd>`;
- `entity.name.type` — имена правил перед блоком `{...}` / `[...]` / `(...)`
  (`var`, `point`, `line`, `circle`);
- `keyword.operator` — `=`, `|`, `->`, `@`, `,`;
- `punctuation.separator` — `:`.

Пример:

```grammar
# спецификация формата
comment : r'#.*'
scalar  : number | string
var {
    assign: id '=' expr { var[$1] = $3.eval }
    use: id { var[$1] }
}
point [ x: number, y: number ]
line ( from: point, to: point )
```

## Переход к определению

Расширение регистрирует поставщика определения (`DefinitionProvider`) для
языка `grammar`. Определением считается имя, за которым следует один из
разделителей `:` `{` `[` `(` — объявление правила или поля:

- `comment : r'#.*'` — скалярное (лексерное) правило;
- `var { ... }` / `point [ ... ]` / `line ( ... )` — объектное/кортежное правило.

Ссылками являются имена типов в телах правил и полей: в примере выше
`scalar : number | string` ссылается на правила `number` и `string`,
а `line ( from: point, to: point )` — на правило `point`.

Действие доступно:

- `F12` или `Ctrl+Click` по имени ссылки — переход к её определению;
- `Alt+F12` — «Peek Definition» (просмотр определения во всплывающем окне);
- команда `grammar: go to definition` (палитра команд и контекстное меню
  редактора для файлов `.grammar`).

При повторном объявлении одного имени предпочтение отдаётся определению с
меньшим отступом (объявление верхнего уровня важнее поля вложенного блока).
Ключевые слова `option`, `inherit` и константы `true` / `false` / `null`
определениями не считаются.

## Использование в других расширениях

Расширение `grammar` предоставляет язык `grammar` и используется как
зависимость другими расширениями проекта, например
[`ved`](../ved/README.md) (через `extensionDependencies` в его
[`package.json`](../ved/package.json)).

## Запуск

1. Открыть каталог `vscode/grammar` в VSCode.
2. `F5` — запуск Extension Development Host.
3. Открыть файл `.grammar` — включится подсветка языка `grammar`.

## Упаковка

```sh
npx @vscode/vsce package
```
