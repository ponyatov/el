# el
## расширение поддержки EDA-форматов

## состав

- `package.json` — манифест расширения
- `extension.js` — точка входа `activate`/`deactivate` (JavaScript, без TypeScript)
- `logo.png` — иконка расширения
- `.vscode/launch.json` — запуск Extension Development Host по `[F5]`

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
