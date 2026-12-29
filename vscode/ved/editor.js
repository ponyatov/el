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

    /** абсолютный путь документа в файловой системе */
    get fsPath() { return this.document.uri.fsPath; }

    get languageId() { return this.document.languageId; }

    /** текущий текст документа */
    text() { return this.document.getText(); }

    /**
     * текущая колонка видимого редактора этого документа (или null, если
     * документ открыт только в фоне). Нужна, чтобы решить, переносить ли
     * редактор в левый набор вкладок.
     */
    column() {
        const ed = vscode.window.visibleTextEditors.find(
            (e) => e.document.uri.toString() === this.document.uri.toString()
        );
        return ed ? ed.viewColumn : null;
    }

    /**
     * показать документ в заданной колонке (левый набор вкладок редакторов).
     * Все .ved-редакторы группируются в одной колонке; повторное открытие
     * того же документа лишь фокусирует существующую вкладку, а не создаёт
     * дубликат (preview:false — вкладка постоянная).
     */
    show(viewColumn) {
        return vscode.window.showTextDocument(this.document, {
            viewColumn: viewColumn,
            preserveFocus: true,
            preview: false
        });
    }

    /**
     * вернуть фокус ввода в текстовый редактор документа. Вызывается, когда
     * системный курсор мыши возвращается из окна рендера в область редактора:
     * панель рендера при наведении курсора забирает фокус (ved.focus), и без
     * этого набор текста продолжал бы уходить в webview.
     * viewColumn — колонка редакторов (текст слева): без неё showTextDocument
     * раскрыл бы вкладку в активной колонке, т.е. мог утащить редактор в
     * правый набор вкладок с рендерами.
     */
    focus(viewColumn) {
        return vscode.window.showTextDocument(this.document, {
            viewColumn: viewColumn,
            preserveFocus: false,
            preview: false
        });
    }

    /** режим сетки по умолчанию: schematic | drawing */
    static gridMode() {
        return vscode.workspace
            .getConfiguration('ved')
            .get('grid.mode', 'schematic');
    }

    /** начертание текста по умолчанию: normal | slanted (шрифт ГОСТ) */
    static fontStyle() {
        return vscode.workspace
            .getConfiguration('ved')
            .get('font.style', 'normal');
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
