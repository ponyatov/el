# `grammar`
## поддержка синтаксиса файлов грамматик `.grammar`
### компонент расширения VSCode

- регистрирует язык `grammar` по расширению файла `.grammar`;
- обеспечивает подсветку синтаксиса форматов описания грамматик и схем данных;
- обеспечивает переход к определению (Go to Definition) правил и типов;
- образец формата — [`../ved/grammar/ved.grammar`](../ved/grammar/ved.grammar).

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
синхронизирована с образцом [`../ved/grammar/ved.grammar`](../ved/grammar/ved.grammar) и с
парсером схемы [`../../src/pro.py`](../../src/pro.py):

- `comment.line` — `//` до конца строки;
- `comment.block` — блочный комментарий `/* ... */`;
- `string.quoted` — обычные строки `'...'` и `"..."`;
- `string.quoted.raw` — «сырые» строки-регэкспы `r'...'` и `r"..."`;
- `constant.numeric` — числа, в т.ч. с экспонентой `1e-12`, `1e3`;
- `variable.parameter` — ссылки на позиции в правилах перезаписи (`$1`, `$3`);
- `constant.language` — `true` / `false` / `null`;
- `keyword.control` — `option`, `inherit`;
- `entity.name.tag` — имена правил, полей и заголовков перед `:`
  (`grammar`, `expr`, `literal`, `linear`), а также аннотации вида `<yyyymmdd>`;
- `entity.name.type` — имена правил перед блоком `{...}` / `[...]` / `(...)`
  (`point`, `unit`, `unit/suffix`);
- `keyword.operator` — `=`, `|`, `->`, `@`, `,`;
- `punctuation.separator` — `:`.

Пример:

```grammar
grammar: ved
description: 'спецификация формата .ved (синтаксис + система типов)'

inherit: generic,shape

expr : scalar | var

// extend with Smalltalk-like syntax
point {
    literal: number '@' number
}

// measurement units
unit {
    linear: 'mil' | 'in' | 'm'
    electric: 'Ohm', 'A' , 'V', 'W', 'F' /* farad */, 'H' /* henry */
    time: 's'
    temp: 'C' | 'F' | 'K'
}

// unit scale suffixes
unit/suffix {
    p: 1e-12
    n: 1e-9
    u: 1e-6
    m: 1e-3
    k: 1e3
    K: 1e3
    M: 1e6
    G: 1e9
}
```

## Переход к определению

Расширение регистрирует поставщика определения (`DefinitionProvider`) для
языка `grammar`. Определением считается имя, за которым следует один из
разделителей `:` `{` `[` `(` — объявление правила или поля:

- `grammar : ved` — заголовок/скалярное (лексерное) правило;
- `point { ... }` / `unit { ... }` / `unit/suffix { ... }` — объектное правило.

Ссылками являются имена типов в телах правил и полей: в примере выше
`expr : scalar | var` ссылается на правила `scalar` и `var`, а
`point { literal: number '@' number }` — на правило `number`.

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
