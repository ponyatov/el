// синхронизация текстового редактора (editor.js) и окна рендера (render.js):
// панель предпросмотра открывается рядом с редактором и обновляется по событиям
// документа и настроек VSCode — без перезагрузки webview
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

const vscode = require('vscode');
const { VedEditor } = require('./editor');
const { renderHtml } = require('./render');

/**
 * Протокол сообщений редактор ↔ рендер (editor.js → split.js → render.js).
 * Значения совпадают с типами, обрабатываемыми в webview (render.js).
 */
const MSG = {
    /** новый текст документа: { type: 'ved.update', text } */
    update: 'ved.update',
    /** смена режима сетки: { type: 'ved.config', mode } */
    config: 'ved.config',
    /** запрос фокуса панели при наведении курсора: { type: 'ved.focus' } */
    focus: 'ved.focus'
};

/**
 * Слой синхронизации: связывает текстовый документ (editor.js) с панелью
 * рендера (render.js). Держит панели предпросмотра, подписан на события
 * документа/настроек и пересылает изменения в webview через postMessage.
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
        /** последний текст каждого документа (для перерисовки) */
        this.texts = new Map();
        this.subscriptions = [];
        this.subscriptions.push(
            vscode.workspace.onDidChangeTextDocument((e) =>
                this.update(e.document)
            ),
            vscode.workspace.onDidCloseTextDocument((doc) => this.close(doc)),
            vscode.workspace.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration('ved.grid.mode')) this.redraw();
            })
        );
    }

    /** открыть split-редактор: текст слева + панель рендера справа */
    open(document) {
        const editor = new VedEditor(document);
        const key = editor.key;
        const existing = this.panels.get(key);
        if (existing) {
            existing.reveal(undefined, true);
            return existing;
        }

        const panel = vscode.window.createWebviewPanel(
            'ved.preview',
            editor.title,
            { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
            {
                enableScripts: true,
                retainContextWhenHidden: true
            }
        );
        const text = editor.text();
        this.texts.set(key, text);
        panel.webview.html = renderHtml(text, VedEditor.gridMode());
        // фокус панели рендера при наведении курсора (сообщение из render.js):
        // перекрестье и хоткеи работают только при активном фокусе webview
        panel.webview.onDidReceiveMessage((msg) => {
            if (msg && msg.type === MSG.focus) panel.reveal(undefined, false);
        }, null, this.subscriptions);
        panel.onDidDispose(() => this.onDispose(key));
        this.panels.set(key, panel);
        return panel;
    }

    /** вкладку рендера нельзя закрыть отдельно от редактора — восстановить */
    onDispose(key) {
        this.panels.delete(key);
        if (this.disposed) return;
        if (this.intentional.has(key)) {
            this.intentional.delete(key);
            return;
        }
        const doc = VedEditor.find(key);
        if (doc) this.open(doc);
    }

    /** синхронизация текста: документ → панель рендера (без перезагрузки webview) */
    update(document) {
        if (!VedEditor.isVed(document)) return;
        const key = document.uri.toString();
        const panel = this.panels.get(key);
        if (!panel) return;
        const text = document.getText();
        this.texts.set(key, text);
        // postMessage вместо panel.webview.html: не перезагружаем webview,
        // поэтому фокус не перескакивает из редактора в окно рендера
        panel.webview.postMessage({ type: MSG.update, text: text });
    }

    /** закрыть панель при закрытии документа (панель следует за редактором) */
    close(document) {
        const key = document.uri.toString();
        const panel = this.panels.get(key);
        if (panel) {
            this.intentional.add(key);
            this.panels.delete(key);
            this.texts.delete(key);
            panel.dispose();
        }
    }

    /** синхронизация настроек: разослать режим сетки во все панели рендера */
    redraw() {
        const mode = VedEditor.gridMode();
        for (const panel of this.panels.values()) {
            panel.webview.postMessage({ type: MSG.config, mode: mode });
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
