# `ved`
## блочно-векторный редактор
### компонент расширения VSCode

## Структура

- [`package.json`](package.json) — манифест расширения (точка входа, команды)
- [`logo.png`](logo.png) — иконка расширения (256×256 RGBA)
- [`extension.js`](extension.js) — код расширения (`activate` / `deactivate`)
- [`.vscodeignore`](.vscodeignore) — исключения при упаковке
- [`.vscode/launch.json`](.vscode/launch.json) — конфигурация запуска/отладки

## Запуск

1. Открыть каталог `vscode/ved` в VSCode.
2. `F5` — запуск Extension Development Host.
3. Команда `ved: hello` из палитры команд (Ctrl+Shift+P).

## Упаковка

```sh
npx @vscode/vsce package
```
