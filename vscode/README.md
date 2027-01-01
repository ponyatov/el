# el
## расширение поддержки EDA-форматов

## состав

- `package.json` — манифест расширения
- `extension.js` — точка входа `activate`/`deactivate` (JavaScript, без TypeScript)
- `logo.png` — иконка расширения
- `.vscode/launch.json` — запуск Extension Development Host по `[F5]`

## поддержка синтаксиса Qucs-S

Реализована подсветка синтаксиса для двух текстовых форматов Qucs-S:

| язык (`id`)        | scope                     | расширения | файл грамматики |
|--------------------|---------------------------|------------|-----------------|
| `qucs-schematic`   | `source.qucs.schematic`   | `.sch`     | [`syntaxes/qucs-schematic.tmLanguage.json`](syntaxes/qucs-schematic.tmLanguage.json) |
| `qucs-library`     | `source.qucs.library`     | `.lib`     | [`syntaxes/qucs-library.tmLanguage.json`](syntaxes/qucs-library.tmLanguage.json) |
| `qucs-symbol`      | `source.qucs.symbol`      | `.sym`     | [`syntaxes/qucs-symbol.tmLanguage.json`](syntaxes/qucs-symbol.tmLanguage.json) |

Поддерживается:

- **`.sch` (Qucs Schematic)** — заголовок `<Qucs Schematic 26.2.0>`, секции
  `Properties / Symbol / Components / Wires / Diagrams / Paintings`, строковые
  значения в кавычках (с `\n`), числа координат, цвета `#RRGGBB`,
  типы компонентов и имена экземпляров. В секции `Symbol` распознаются
  условное обозначение `.ID`, порт `.PortSym` и графические примитивы
  `Line / EArc / Rectangle / Ellipse / Text`.
- **`.lib` (Qucs Library)** — заголовок `<Qucs Library 1.0 "имя">`, XML-теги и
  атрибуты, блочные комментарии `<!-- -->`, примитивы символов
  (`Line/Arc/Rectangle/Ellipse/Text/Port`), а также SPICE-нетлист внутри
  `<Model>` (`.Def:`, `_net`, `Параметр=Значение`).
- **`.sym` (Qucs Symbol)** — заголовок `<Qucs Schematic 26.2.0>` и секция
  `Symbol`.

Дополнительно:

- `language-configuration/` — настройки скобок, автозакрытия кавычек и
  комментариев для каждого языка;
- `snippets/` — шаблоны: каркас файла, компонент, порт, провод, painting-текст,
  стрелка, линия, примитивы символа библиотеки, а также каркас `.sym`.

## запуск

запуск Extension Development Host из командной строки:

```sh
code --extensionDevelopmentPath=~/el/vscode ~/el
```

## установка

сборка пакета `.vsix` и установка через командную строку `code`:

```sh
cd ~/el/vscode
npx @vscode/vsce package
code --install-extension el-0.0.1.vsix
```
