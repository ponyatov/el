// минимальный split-редактор формата ved (без рендера графики)
// слева — штатный текстовый редактор VSCode, справа — панель предпросмотра
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

const path = require('path');
const vscode = require('vscode');

class VedEditor {
    /** @param {vscode.ExtensionContext} context */
    constructor(context) {
        this.context = context;
        /** @type {Map<string, vscode.WebviewPanel>} */
        this.panels = new Map();
        /** ключи панелей, закрываемых намеренно (вместе с редактором) */
        this.intentional = new Set();
        this.disposed = false;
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
        panel.webview.html = this.html();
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

    /** обновить предпросмотр при изменении документа */
    update(document) {
        const panel = this.panels.get(document.uri.toString());
        if (panel) panel.webview.html = this.html();
    }

    /** закрыть панель при закрытии документа */
    close(document) {
        const key = document.uri.toString();
        const panel = this.panels.get(key);
        if (panel) {
            this.intentional.add(key);
            this.panels.delete(key);
            panel.dispose();
        }
    }

    /** перерисовать все панели (например, при смене режима сетки) */
    redraw() {
        for (const panel of this.panels.values()) {
            panel.webview.html = this.html();
        }
    }

    /** режим сетки по умолчанию: schematic | drawing */
    gridMode() {
        return vscode.workspace
            .getConfiguration('ved')
            .get('grid.mode', 'schematic');
    }

    /** HTML панели: сетка привязки во всё окно + интерактив (зум, хоткеи) */
    html() {
        const mode = JSON.stringify(this.gridMode());
        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy"
      content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
<style>
    html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; }
    svg { display: block; width: 100%; height: 100%;
          background: var(--vscode-editor-background); outline: none; }
    .grid { display: none; }
    .grid.on { display: block; }
</style>
</head>
<body>
<svg id="canvas" viewBox="0 0 120 80" preserveAspectRatio="xMidYMid meet"
     tabindex="0" xmlns="http://www.w3.org/2000/svg">
    <defs>
        <pattern id="dots" width="2.54" height="2.54" patternUnits="userSpaceOnUse">
            <path d="M0 0h0" fill="none"
                  stroke="var(--vscode-editor-foreground)" stroke-width="2"
                  stroke-linecap="round" vector-effect="non-scaling-stroke"/>
        </pattern>
        <pattern id="mm1" width="1" height="1" patternUnits="userSpaceOnUse">
            <path d="M1 0H0V1" fill="none"
                  stroke="var(--vscode-editor-foreground)" stroke-width="1"
                  opacity="0.125" vector-effect="non-scaling-stroke"/>
        </pattern>
        <pattern id="mm5" width="5" height="5" patternUnits="userSpaceOnUse">
            <rect width="5" height="5" fill="url(#mm1)"/>
            <path d="M5 0H0V5" fill="none"
                  stroke="var(--vscode-editor-foreground)" stroke-width="1"
                  opacity="0.25" vector-effect="non-scaling-stroke"/>
        </pattern>
        <pattern id="mm10" width="10" height="10" patternUnits="userSpaceOnUse">
            <rect width="10" height="10" fill="url(#mm5)"/>
            <path d="M10 0H0V10" fill="none"
                  stroke="var(--vscode-editor-foreground)" stroke-width="1"
                  opacity="0.5" vector-effect="non-scaling-stroke"/>
        </pattern>
    </defs>
    <rect id="grid-schematic" class="grid" x="-100000" y="-100000"
          width="200000" height="200000" fill="url(#dots)"/>
    <rect id="grid-drawing" class="grid" x="-100000" y="-100000"
          width="200000" height="200000" fill="url(#mm10)"/>
</svg>
<script>
(function () {
    const svg = document.getElementById('canvas');
    const layers = {
        schematic: document.getElementById('grid-schematic'),
        drawing: document.getElementById('grid-drawing')
    };
    const MIN = 0.2, MAX = 100, STEP = 1.2;
    let mode = ${mode};
    let scale = 4;          // пикселей на миллиметр (зум)
    let vx = -20, vy = -20; // левый верхний угол viewBox, мм

    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

    function apply() {
        const r = svg.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const vw = r.width / scale, vh = r.height / scale;
        svg.setAttribute('viewBox', vx + ' ' + vy + ' ' + vw + ' ' + vh);
        for (const k in layers) layers[k].classList.toggle('on', k === mode);
    }

    // масштаб относительно центра области
    function zoom(factor) {
        const r = svg.getBoundingClientRect();
        const vw = r.width / scale, vh = r.height / scale;
        const cx = vx + vw / 2, cy = vy + vh / 2;
        scale = clamp(scale * factor, MIN, MAX);
        const nvw = r.width / scale, nvh = r.height / scale;
        vx = cx - nvw / 2; vy = cy - nvh / 2;
        apply();
    }

    // зум колесом мыши — относительно курсора
    svg.addEventListener('wheel', function (e) {
        e.preventDefault();
        const r = svg.getBoundingClientRect();
        const mx = (e.clientX - r.left) / r.width;
        const my = (e.clientY - r.top) / r.height;
        const vw = r.width / scale, vh = r.height / scale;
        const ux = vx + mx * vw, uy = vy + my * vh;
        const factor = e.deltaY < 0 ? STEP : 1 / STEP;
        scale = clamp(scale * factor, MIN, MAX);
        const nvw = r.width / scale, nvh = r.height / scale;
        vx = ux - mx * nvw; vy = uy - my * nvh;
        apply();
    }, { passive: false });

    // хоткеи по физическим клавишам (event.code) — не зависят от раскладки en/ru
    window.addEventListener('keydown', function (e) {
        switch (e.code) {
            case 'KeyG':
                mode = (mode === 'schematic') ? 'drawing' : 'schematic';
                apply();
                e.preventDefault();
                break;
            case 'Minus': case 'NumpadSubtract':
                zoom(1 / STEP);
                e.preventDefault();
                break;
            case 'Equal': case 'NumpadAdd':
                zoom(STEP);
                e.preventDefault();
                break;
        }
    });

    window.addEventListener('resize', apply);
    svg.addEventListener('mousedown', function () { svg.focus(); });
    svg.focus();
    apply();
})();
</script>
</body>
</html>`;
    }

    dispose() {
        this.disposed = true;
        for (const panel of this.panels.values()) panel.dispose();
        this.panels.clear();
        for (const s of this.subscriptions) s.dispose();
    }
}

module.exports = { VedEditor };
