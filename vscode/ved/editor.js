// split-редактор формата ved (текст + рендер фигур на SVG-канвасе)
// слева — штатный текстовый редактор VSCode, справа — панель предпросмотра
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

const path = require('path');
const vscode = require('vscode');
const { renderHtml } = require('./render');

class VedEditor {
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

    /** открыть split-редактор для документа (текст + панель предпросмотра) */
    open(document) {
        const key = document.uri.toString();
        const existing = this.panels.get(key);
        if (existing) {
            existing.reveal(undefined, true);
            return existing;
        }

        const panel = vscode.window.createWebviewPanel(
            'ved.preview',
            path.basename(document.uri.fsPath),
            { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
            {
                enableScripts: true,
                retainContextWhenHidden: true
            }
        );
        const text = document.getText();
        this.texts.set(key, text);
        panel.webview.html = renderHtml(text, this.gridMode());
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
        const doc = vscode.workspace.textDocuments.find(
            (d) => d.uri.toString() === key && d.languageId === 'ved'
        );
        if (doc) this.open(doc);
    }

    /** обновить предпросмотр при изменении документа (без перезагрузки панели) */
    update(document) {
        const key = document.uri.toString();
        const panel = this.panels.get(key);
        if (panel) {
            const text = document.getText();
            this.texts.set(key, text);
            // postMessage вместо panel.webview.html: не перезагружаем webview,
            // поэтому фокус не перескакивает из редактора в окно рендера
            panel.webview.postMessage({ type: 'ved.update', text: text });
        }
    }

    /** закрыть панель при закрытии документа */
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

    /** перерисовать все панели (например, при смене режима сетки) */
    redraw() {
        const mode = this.gridMode();
        for (const panel of this.panels.values()) {
            panel.webview.postMessage({ type: 'ved.config', mode: mode });
        }
    }

    /** режим сетки по умолчанию: schematic | drawing */
    gridMode() {
        return vscode.workspace
            .getConfiguration('ved')
            .get('grid.mode', 'schematic');
    }

    dispose() {
        this.disposed = true;
        for (const panel of this.panels.values()) panel.dispose();
        this.panels.clear();
        for (const s of this.subscriptions) s.dispose();
    }
}

module.exports = { VedEditor };
