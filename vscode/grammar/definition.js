// переход к определению (Go to Definition) в файлах грамматик .grammar
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

const vscode = require('vscode');

// идентификатор: имя правила, поля или типа (допускается `/`, напр. `unit/suffix`)
const WORD = /[A-Za-z_][A-Za-z0-9_/]*/;

// строка-определение: имя, за которым (через пробелы) идёт один из
// разделителей `:` `{` `[` `(` — т.е. объявление правила или поля:
//
//     comment : r'#.*'      скалярное (лексерное) правило
//     var { ... }           объектное правило
//     point [ ... ]         объектное правило
//     line ( ... )          кортежное правило
//
// Ссылками на такие имена являются имена типов в телах правил и полей,
// например `scalar : number | string` ссылается на правила `number`, `string`.
const DEF = /^(\s*)([A-Za-z_][A-Za-z0-9_/]*)(\s*)([:{[(])/;

// ключевые слова/константы языка не являются определяемыми именами
const RESERVED = new Set([
    'option', 'inherit', 'true', 'false', 'null'
]);

/**
 * Поставщик определения для языка `grammar`.
 *
 * Собирает карту определений документа: имя -> позиция его объявления.
 * При повторном объявлении одного имени предпочтение отдаётся определению
 * с меньшим отступом (объявление верхнего уровня важнее поля вложенного
 * блока). Переход выполняется по имени под курсором.
 */
class GrammarDefinitionProvider {
    /**
     * Собирает определения документа.
     * @param {vscode.TextDocument} document
     * @returns {Map<string, { indent: number, location: vscode.Location }>}
     */
    static definitions(document) {
        /** @type {Map<string, { indent: number, location: vscode.Location }>} */
        const defs = new Map();
        let inBlock = false;    // внутри блочного комментария /* ... */
        for (let line = 0; line < document.lineCount; line++) {
            let text = document.lineAt(line).text;

            // продолжение блочного комментария с предыдущей строки
            if (inBlock) {
                const end = text.indexOf('*/');
                if (end < 0) continue;      // строка целиком внутри комментария
                text = ' '.repeat(end + 2) + text.slice(end + 2);
                inBlock = false;
            }

            // строчный комментарий `//` или `#` — отбрасываем хвост строки
            const cut = text.search(/\/\/|#/);
            if (cut >= 0) text = text.slice(0, cut);

            // блочный комментарий, начинающийся на этой строке
            const begin = text.indexOf('/*');
            if (begin >= 0) {
                const end = text.indexOf('*/', begin + 2);
                if (end < 0) {
                    inBlock = true;
                    text = text.slice(0, begin);
                } else {
                    text = text.slice(0, begin) +
                        ' '.repeat(end + 2 - begin) + text.slice(end + 2);
                }
            }

            const m = DEF.exec(text);
            if (!m) continue;
            const indent = m[1].length;
            const name = m[2];
            if (RESERVED.has(name)) continue;
            const prev = defs.get(name);
            // уже есть определение с не большим отступом — оставляем его
            if (prev && prev.indent <= indent) continue;
            const range = new vscode.Range(
                line, indent, line, indent + name.length
            );
            defs.set(name, {
                indent,
                location: new vscode.Location(document.uri, range)
            });
        }
        return defs;
    }

    /**
     * @param {vscode.TextDocument} document
     * @param {vscode.Position} position
     * @returns {vscode.Location | null}
     */
    provideDefinition(document, position) {
        const range = document.getWordRangeAtPosition(position, WORD);
        if (!range) return null;
        const word = document.getText(range);
        const hit = GrammarDefinitionProvider.definitions(document).get(word);
        return hit ? hit.location : null;
    }
}

/**
 * Регистрирует переход к определению для языка `grammar`
 * (F12, Ctrl+Click, «Go to Definition», «Peek Definition»).
 * @param {vscode.ExtensionContext} context
 */
function registerDefinition(context) {
    context.subscriptions.push(
        vscode.languages.registerDefinitionProvider(
            { language: 'grammar' },
            new GrammarDefinitionProvider()
        )
    );
}

module.exports = { GrammarDefinitionProvider, registerDefinition };
