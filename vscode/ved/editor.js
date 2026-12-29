// текстовая сторона split-редактора формата ved (штатный редактор VSCode)
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

const path = require('path');
const vscode = require('vscode');

/**
 * Текстовая сторона split-редактора: документ ved и настройки редактора.
 * Отвечает только за доступ к тексту/заголовку документа и конфигурации,
 * панелью рендера не управляет — синхронизацией занимается split.js.
 */
class VedEditor {
    /** @param {vscode.TextDocument} document */
    constructor(document) {
        this.document = document;
    }

    /** ключ синхронизации с панелью рендера (URI документа) */
    get key() { return this.document.uri.toString(); }

    /** заголовок вкладки панели рендера */
    get title() { return path.basename(this.document.uri.fsPath); }

    get languageId() { return this.document.languageId; }

    /** текущий текст документа */
    text() { return this.document.getText(); }

    /** режим сетки по умолчанию: schematic | drawing */
    static gridMode() {
        return vscode.workspace
            .getConfiguration('ved')
            .get('grid.mode', 'schematic');
    }

    /** относится ли документ к языку ved */
    static isVed(document) {
        return !!document && document.languageId === 'ved';
    }

    /** найти открытый документ ved по ключу синхронизации */
    static find(key) {
        return vscode.workspace.textDocuments.find(
            (d) => d.uri.toString() === key && d.languageId === 'ved'
        );
    }
}

module.exports = { VedEditor };
