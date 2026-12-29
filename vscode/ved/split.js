// синхронизация текстового редактора (editor.js) и окна рендера (render.js):
// панель предпросмотра открывается рядом с редактором и обновляется по событиям
// документа и настроек VSCode — без перезагрузки webview. Граф зависимостей
// между .ved-файлами (sync.js) определяет, какие рендеры затронуты изменением
// файла или связей между ними, и перерисовывает их актуальными данными
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

const fs = require('fs');
const vscode = require('vscode');
const { VedEditor } = require('./editor');
const { renderHtml } = require('./render');
const { VedSync } = require('./sync');

/**
 * Протокол сообщений редактор ↔ рендер (editor.js → split.js → render.js).
 * Значения совпадают с типами, обрабатываемыми в webview (render.js).
 */
const MSG = {
    /** новый текст документа и (опц.) библиотека: { type: 'ved.update', text, library? } */
    update: 'ved.update',
    /** смена режима сетки: { type: 'ved.config', mode } */
    config: 'ved.config',
    /** запрос фокуса панели при наведении курсора: { type: 'ved.focus' } */
    focus: 'ved.focus',
    /** возврат фокуса в редактор при уходе курсора из рендера: { type: 'ved.blur' } */
    blur: 'ved.blur'
};

/**
 * Колонки split-редактора: текстовая сторона слева (ViewColumn.One), панель
 * рендера справа (ViewColumn.Two). Фиксированные колонки группируют вкладки:
 * все .ved-редакторы собираются в левом наборе, все рендеры — в правом,
 * независимо от того, какая группа активна в момент открытия.
 */
const COL = {
    editor: vscode.ViewColumn.One,
    render: vscode.ViewColumn.Two
};

/**
 * Слой синхронизации: связывает текстовый документ (editor.js) с панелью
 * рендера (render.js). Держит панели предпросмотра, подписан на события
 * документа/настроек/файлов и пересылает изменения в webview через postMessage.
 * Граф зависимостей (sync.js) определяет, какие панели затронуты изменением
 * .ved-файла или связей между файлами.
 */
class VedSplit {
    /** @param {vscode.ExtensionContext} context */
    constructor(context) {
        this.context = context;
        /** @type {Map<string, vscode.WebviewPanel>} */
        this.panels = new Map();
        /** ключи панелей, закрываемых намеренно (вместе с редактором) */
        this.intentional = new Set();
        this.disposed = false;
        /** защита от рекурсии при взаимной активации парных табов */
        this.pairing = false;
        /** последний текст каждого документа (для перерисовки) */
        this.texts = new Map();
        /** ключ панели -> абсолютный путь документа */
        this.fsPaths = new Map();
        /** ключ панели -> JSON библиотеки (дедупликация сообщений) */
        this.libs = new Map();
        /** граф зависимостей .ved-файлов: библиотека + затронутые рендеры */
        this.sync = new VedSync();
        this.subscriptions = [];
        this.subscriptions.push(
            vscode.workspace.onDidChangeTextDocument((e) =>
                this.update(e.document)
            ),
            vscode.workspace.onDidCloseTextDocument((doc) => this.close(doc)),
            vscode.workspace.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration('ved.grid.mode') ||
                    e.affectsConfiguration('ved.font.style')) this.redraw();
            }),
            // активация вкладки редактора -> раскрыть парную вкладку рендера
            vscode.window.onDidChangeActiveTextEditor((ed) =>
                this.onActiveEditor(ed)
            )
        );
        // наблюдение за .ved-файлами на диске: изменение файла библиотеки
        // (в т.ч. не открытого в редакторе) перерисовывает зависящие рендеры
        const watcher = vscode.workspace.createFileSystemWatcher('**/*.ved');
        this.subscriptions.push(
            watcher,
            watcher.onDidChange((uri) => this.onFile(uri)),
            watcher.onDidCreate((uri) => this.onFile(uri)),
            watcher.onDidDelete((uri) => this.onDelete(uri))
        );
    }

    /** открыть split-редактор: текст слева + панель рендера справа */
    open(document) {
        const editor = new VedEditor(document);
        const key = editor.key;
        const existing = this.panels.get(key);
        if (existing) {
            // одинаковые рендеры сливаются в одну вкладку: панель документа
            // переиспользуется, повторное открытие лишь раскрывает её
            existing.reveal(COL.render, true);
            return existing;
        }
        // текстовая сторона — всегда в левой колонке (набор вкладок редакторов):
        // редактор, оказавшийся в другой колонке (напр. в правой с рендерами),
        // переносится в левую — так все .ved-редакторы группируются вместе
        const column = editor.column();
        if (column !== null && column !== COL.editor) editor.show(COL.editor);

        const panel = vscode.window.createWebviewPanel(
            'ved.preview',
            editor.title,
            { viewColumn: COL.render, preserveFocus: true },
            {
                enableScripts: true,
                retainContextWhenHidden: true
            }
        );
        const text = editor.text();
        this.texts.set(key, text);
        this.fsPaths.set(key, editor.fsPath);
        this.sync.setFile(editor.fsPath, text);
        const lib = this.sync.library(editor.fsPath);
        this.libs.set(key, JSON.stringify(lib));
        panel.webview.html = renderHtml(
            text,
            VedEditor.gridMode(),
            lib,
            this.fonts(panel),
            panel.webview.cspSource,
            VedEditor.fontStyle()
        );
        // фокус панели рендера при наведении курсора (сообщение из render.js):
        // перекрестье и хоткеи работают только при активном фокусе webview.
        // Колонка панели задаётся явно (panel.viewColumn): reveal(undefined, ...)
        // мог перетащить панель в группу редактора и при закрытии утащить её.
        // При уходе курсора из рендера (ved.blur) фокус возвращается в редактор.
        panel.webview.onDidReceiveMessage((msg) => {
            if (!msg) return;
            if (msg.type === MSG.focus) {
                panel.reveal(COL.render, false);
            } else if (msg.type === MSG.blur) {
                editor.focus(COL.editor);
            }
        }, null, this.subscriptions);
        panel.onDidDispose(() => this.onDispose(key));
        // активация вкладки рендера -> раскрыть парную вкладку редактора
        panel.onDidChangeViewState((e) => this.onViewState(key, e.webviewPanel));
        this.panels.set(key, panel);
        return panel;
    }

    /**
     * активирована вкладка текстового редактора .ved: раскрыть парную вкладку
     * рендера в правой колонке (без перехвата фокуса — preserveFocus), чтобы
     * в обоих наборах вкладок отображался один и тот же документ.
     */
    onActiveEditor(ed) {
        if (this.pairing) return;
        if (!ed || !VedEditor.isVed(ed.document)) return;
        const key = ed.document.uri.toString();
        const panel = this.panels.get(key);
        if (!panel || panel.active) return;
        this.pairing = true;
        panel.reveal(COL.render, true);
        setTimeout(() => { this.pairing = false; }, 0);
    }

    /**
     * активирована вкладка рендера: раскрыть парную вкладку редактора в левой
     * колонке (preserveFocus — фокус остаётся в окне рендера).
     */
    onViewState(key, panel) {
        if (this.pairing || !panel.active) return;
        const doc = VedEditor.find(key);
        if (!doc) return;
        this.pairing = true;
        new VedEditor(doc).show(COL.editor);
        setTimeout(() => { this.pairing = false; }, 0);
    }

    /**
     * вкладка рендера закрыта пользователем: закрыть и парный редактор, чтобы
     * пара «редактор + рендер» закрывалась целиком с любой стороны. Если панель
     * закрыта программно вслед за редактором (close), закрывать редактор не
     * нужно — ключ помечен в intentional.
     */
    onDispose(key) {
        this.panels.delete(key);
        if (this.disposed) return;
        if (this.intentional.has(key)) {
            this.intentional.delete(key);
            return;
        }
        const doc = VedEditor.find(key);
        if (!doc) return;
        // вкладка редактора не найдена (документ открыт без видимой вкладки) —
        // вернуть панель, чтобы пара осталась вместе
        if (!this.closeEditor(key)) this.open(doc);
    }

    /**
     * закрыть вкладку текстового редактора документа (если она открыта).
     * Закрытие вкладки вызывает onDidCloseTextDocument, который подчистит
     * состояние (close). @returns {boolean} найдена ли и закрыта вкладка
     */
    closeEditor(key) {
        for (const group of vscode.window.tabGroups.all) {
            for (const tab of group.tabs) {
                const input = tab.input;
                if (
                    input instanceof vscode.TabInputText &&
                    input.uri.toString() === key
                ) {
                    vscode.window.tabGroups.close(tab).then(undefined, () => {});
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * синхронизация текста: документ → панель рендера (без перезагрузки webview).
     * Изменение документа может затронуть и другие открытые .ved (кросс-файловые
     * ссылки), поэтому перерисовываются все затронутые рендеры.
     */
    update(document) {
        if (!VedEditor.isVed(document)) return;
        const key = document.uri.toString();
        if (!this.panels.has(key)) return;
        const fsPath = document.uri.fsPath;
        const text = document.getText();
        this.texts.set(key, text);
        this.sync.setFile(fsPath, text);
        this.redrawAffected(this.sync.affected(fsPath));
    }

    /** перерисовать все открытые рендеры, затронутые изменением (по графу) */
    redrawAffected(affected) {
        for (const [key, panel] of this.panels) {
            const fsPath = this.fsPaths.get(key);
            if (!fsPath || !affected.has(fsPath)) continue;
            const doc = VedEditor.find(key);
            if (!doc) continue;
            const text = doc.getText();
            this.texts.set(key, text);
            this.sync.setFile(fsPath, text);
            const lib = this.sync.library(fsPath);
            const json = JSON.stringify(lib);
            const changed = this.libs.get(key) !== json;
            this.libs.set(key, json);
            // postMessage вместо panel.webview.html: не перезагружаем webview,
            // поэтому фокус не перескакивает из редактора в окно рендера.
            // Библиотека шлётся только при изменении (дедупликация)
            const msg = { type: MSG.update, text: text };
            if (changed) msg.library = lib;
            panel.webview.postMessage(msg);
        }
    }

    /** файл .ved изменён/создан на диске: обновить граф и затронутые рендеры */
    onFile(uri) {
        const fsPath = uri.fsPath;
        const doc = vscode.workspace.textDocuments.find(
            (d) => d.uri.fsPath === fsPath && VedEditor.isVed(d)
        );
        let text;
        if (doc) text = doc.getText();
        else {
            try { text = fs.readFileSync(fsPath, 'utf8'); }
            catch (e) { return; }
        }
        this.sync.setFile(fsPath, text);
        this.redrawAffected(this.sync.affected(fsPath));
    }

    /** файл .ved удалён: затронутые рендеры считаем ДО удаления из графа */
    onDelete(uri) {
        const fsPath = uri.fsPath;
        const affected = this.sync.affected(fsPath);
        this.sync.removeFile(fsPath);
        this.redrawAffected(affected);
    }

    /** закрыть панель при закрытии документа (панель следует за редактором) */
    close(document) {
        const key = document.uri.toString();
        const panel = this.panels.get(key);
        if (panel) {
            this.intentional.add(key);
            this.panels.delete(key);
            this.texts.delete(key);
            this.fsPaths.delete(key);
            this.libs.delete(key);
            panel.dispose();
        }
        // документ закрыт — вернуть файл к версии на диске
        this.sync.removeFile(document.uri.fsPath);
    }

    /**
     * URI шрифтов ГОСТ из поставки расширения: локальные ресурсы webview
     * (fonts/*.woff2) — рендер подключает их как @font-face, без обращения к
     * сети (offline). regular — прямое начертание, slanted — наклонное.
     */
    fonts(panel) {
        const dir = vscode.Uri.joinPath(this.context.extensionUri, 'fonts');
        return {
            regular: panel.webview
                .asWebviewUri(vscode.Uri.joinPath(dir, 'gost-type-a-regular.woff2'))
                .toString(),
            slanted: panel.webview
                .asWebviewUri(vscode.Uri.joinPath(dir, 'gost-type-a-slanted.woff2'))
                .toString()
        };
    }

    /** синхронизация настроек: разослать режим сетки и начертание во все рендеры */
    redraw() {
        const mode = VedEditor.gridMode();
        const fontStyle = VedEditor.fontStyle();
        for (const panel of this.panels.values()) {
            panel.webview.postMessage({
                type: MSG.config,
                mode: mode,
                fontStyle: fontStyle
            });
        }
    }

    dispose() {
        this.disposed = true;
        for (const panel of this.panels.values()) panel.dispose();
        this.panels.clear();
        for (const s of this.subscriptions) s.dispose();
    }
}

module.exports = { VedSplit, MSG };
