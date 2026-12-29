// переход к определению (Go to Definition) в файлах грамматик .grammar
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

const vscode = require('vscode');

// идентификатор: имя правила, поля или типа
const WORD = /[A-Za-z_][A-Za-z0-9_]*/;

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
const DEF = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*)([:{[(])/;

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
        for (let line = 0; line < document.lineCount; line++) {
            const text = document.lineAt(line).text;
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
