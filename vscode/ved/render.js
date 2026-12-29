// окно рендера формата ved (SVG-канвас: сетка, зум, разбор и отрисовка фигур)
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

/**
 * HTML панели рендера: сетка привязки во всё окно + интерактив (зум, хоткеи).
 * @param {string} text исходный текст документа ved
 * @param {string} gridMode режим сетки по умолчанию: schematic | drawing
 * @param {string[]} [library] исходники .ved-библиотеки (общие слои/блоки):
 *   разбираются ДО документа, поэтому `layer:` и `sample:` разрешаются через
 *   другие .ved-файлы (кросс-файловые ссылки)
 * @param {{regular?: string, slanted?: string}} [fonts] URI шрифтов ГОСТ в
 *   поставке расширения (локальные ресурсы webview, offline): regular —
 *   прямое начертание, slanted — наклонное (font-style: italic)
 * @param {string} [cspSource] источник ресурсов webview (webview.cspSource)
 *   для директивы font-src Content-Security-Policy
 * @param {string} [fontStyle] начертание текста по умолчанию: normal | slanted
 * @returns {string} HTML-документ для vscode.WebviewPanel.webview.html
 */
function renderHtml(text, gridMode, library, fonts, cspSource, fontStyle) {
    const mode = JSON.stringify(gridMode);
    const src = JSON.stringify(text || '').replace(/</g, '\\u003c');
    const lib = JSON.stringify(library || []).replace(/</g, '\\u003c');
    // шрифты ГОСТ (offline): подключаются из поставки расширения как
    // локальные ресурсы webview; при отсутствии — системный sans-serif
    const fnt = fonts || {};
    const regular = fnt.regular ? JSON.stringify(fnt.regular).replace(/</g, '\\u003c') : null;
    const slanted = fnt.slanted ? JSON.stringify(fnt.slanted).replace(/</g, '\\u003c') : null;
    const style = (fontStyle === 'slanted') ? 'slanted' : 'normal';
    const fontSrc = cspSource ? ' font-src ' + cspSource + ';' : '';
    const face = (regular || slanted)
        ? `@font-face { font-family: 'GOST Type A'; font-style: normal; font-weight: normal;
                       src: url(${regular || slanted}) format('woff2'); }
    @font-face { font-family: 'GOST Type A'; font-style: italic; font-weight: normal;
                       src: url(${slanted || regular}) format('woff2'); }
    `
        : '';
    const family = (regular || slanted) ? "'GOST Type A', sans-serif" : 'sans-serif';
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy"
      content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';${fontSrc}">
<style>
    ${face}
    html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; }
    svg { display: block; width: 100%; height: 100%;
          background: var(--vscode-editor-background); outline: none; }
    .grid { display: none; }
    .grid.on { display: block; }
    .crosshair { display: none; opacity: 0.8; pointer-events: none; }
    .crosshair.on { display: block; }
    .crosshair line { stroke: var(--vscode-editor-foreground); stroke-width: 1;
                      vector-effect: non-scaling-stroke; }
</style>
</head>
<body>
<svg id="canvas" viewBox="0 0 120 80" preserveAspectRatio="xMidYMid meet"
     tabindex="0" xmlns="http://www.w3.org/2000/svg">
    <defs>
        <pattern id="dots" width="2.54" height="2.54" patternUnits="userSpaceOnUse">
            <path d="M0 0h0" fill="none"
                  stroke="var(--vscode-editor-foreground)" stroke-width="1"
                  opacity="0.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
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
    <!-- система координат: +Y направлена вверх (математическая), поэтому
         группа отрисовки отражена по Y (scale(1,-1)) -->
    <g id="drawing" class="drawing" transform="scale(1,-1)"></g>
    <g id="crosshair" class="crosshair">
        <line id="cross-v" x1="0" y1="0" x2="0" y2="0"/>
        <line id="cross-h" x1="0" y1="0" x2="0" y2="0"/>
    </g>
</svg>
<script>
(function () {
    const svg = document.getElementById('canvas');
    const layers = {
        schematic: document.getElementById('grid-schematic'),
        drawing: document.getElementById('grid-drawing')
    };
    const crosshair = document.getElementById('crosshair');
    const crossV = document.getElementById('cross-v');
    const crossH = document.getElementById('cross-h');
    // API webview: сохранение состояния вида между перерисовками
    const vscodeApi = (typeof acquireVsCodeApi === 'function') ? acquireVsCodeApi() : null;
    const savedState = (vscodeApi && vscodeApi.getState()) || {};
    const MIN = 0.2, MAX = 100, STEP = 1.2;
    // пикселей на 1 физический мм — измеряем CSS-единицу mm (учитывает DPI/разрешение)
    const MM_PX = (function () {
        const d = document.createElement('div');
        d.style.cssText = 'position:absolute;width:1mm;height:1mm;visibility:hidden;';
        document.body.appendChild(d);
        const w = d.getBoundingClientRect().width || (96 / 25.4);
        d.remove();
        return w;
    })();
    const ZOOM1 = MM_PX;    // масштаб 1:1 — 1 mm сетки занимает ровно 1 mm на экране
    let SRC = ${src};       // исходный текст документа ved
    let LIB = ${lib};       // исходники .ved-библиотеки (кросс-файловые ссылки)
    let mode = ${mode};
    const FAMILY = ${JSON.stringify(family)}; // шрифт текста (ГОСТ Type A, offline)
    let fontStyle = ${JSON.stringify(style)}; // начертание текста: normal | slanted
    let scale = 4;          // пикселей на миллиметр (зум)
    let vx = -20, vy = -20; // левый верхний угол viewBox, мм
    let px = null, py = null; // последняя позиция курсора (пикселей, относительно канваса)
    let focused = document.hasFocus(); // фокус ввода в окне рендера

    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

    // шаг привязки сетки (мм) для текущего режима
    const STEP_MM = { schematic: 2.54, drawing: 1 };
    function snap(v) {
        const s = STEP_MM[mode] || 1;
        return Math.round(v / s) * s;
    }

    // глобальный перекрестье-курсор: бесконечные линии, привязанные к сетке.
    // Виден только при активном фокусе ввода и известной позиции курсора.
    function drawCrosshair() {
        if (!focused || px === null) { crosshair.classList.remove('on'); return; }
        const r = svg.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const vw = r.width / scale, vh = r.height / scale;
        const ux = vx + (px / r.width) * vw;
        const uy = vy + (py / r.height) * vh;
        const x = snap(ux), y = snap(uy);
        crossV.setAttribute('x1', x); crossV.setAttribute('x2', x);
        crossV.setAttribute('y1', vy); crossV.setAttribute('y2', vy + vh);
        crossH.setAttribute('y1', y); crossH.setAttribute('y2', y);
        crossH.setAttribute('x1', vx); crossH.setAttribute('x2', vx + vw);
        crosshair.classList.add('on');
    }

    function apply() {
        const r = svg.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const vw = r.width / scale, vh = r.height / scale;
        svg.setAttribute('viewBox', vx + ' ' + vy + ' ' + vw + ' ' + vh);
        for (const k in layers) layers[k].classList.toggle('on', k === mode);
        drawCrosshair();
        if (vscodeApi) vscodeApi.setState({ scale: scale, vx: vx, vy: vy });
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

    // установить абсолютный масштаб, сохраняя точку (cx,cy) пикселей на месте
    function setScale(newScale, cx, cy) {
        const r = svg.getBoundingClientRect();
        const fx = cx / r.width, fy = cy / r.height;
        const vw = r.width / scale, vh = r.height / scale;
        const ux = vx + fx * vw, uy = vy + fy * vh;
        scale = clamp(newScale, MIN, MAX);
        const nvw = r.width / scale, nvh = r.height / scale;
        vx = ux - fx * nvw; vy = uy - fy * nvh;
        apply();
    }

    // зум колесом мыши — относительно курсора
    svg.addEventListener('wheel', function (e) {
        e.preventDefault();
        const r = svg.getBoundingClientRect();
        const factor = e.deltaY < 0 ? STEP : 1 / STEP;
        setScale(scale * factor, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });

    // хоткеи по физическим клавишам (event.code) — не зависят от раскладки en/ru.
    // Обработчик на window webview (у панели рендера собственное окно, отличное
    // от текстового редактора слева): срабатывает, когда фокус находится в окне
    // рендера, и не перехватывается при наборе текста в редакторе.
    // Привязка к svg ненадёжна: первый клик уходит на фокусировку iframe
    // webview, и keydown до самого канваса может не доходить.
    window.addEventListener('keydown', function (e) {
        if (!focused) return;   // хоткеи только при активном фокусе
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

    // активация фокуса ввода при наведении системного курсора на окно рендера:
    // при перемещении мыши поверх канваса webview получает фокус, и тогда
    // становятся доступны перекрестье и хоткеи.
    svg.addEventListener('mouseenter', function () {
        window.focus();
        svg.focus();
        // попросить расширение сфокусировать саму панель webview: фокус ввода
        // в webview нельзя надёжно захватить из iframe одним window.focus()
        if (vscodeApi) vscodeApi.postMessage({ type: 'ved.focus' });
    });
    // возврат фокуса в текстовый редактор при уходе курсора из окна рендера:
    // панель забрала фокус при наведении, поэтому при возврате мыши в область
    // редактора фокус нужно вернуть туда — иначе набор текста уходит в webview
    document.addEventListener('mouseleave', function () {
        if (vscodeApi) vscodeApi.postMessage({ type: 'ved.blur' });
    });
    // отслеживание фокуса webview: перекрестье видно только при активном фокусе
    window.addEventListener('focus', function () { focused = true; drawCrosshair(); });
    window.addEventListener('blur', function () { focused = false; crosshair.classList.remove('on'); });

    // курсор-перекрестье: слежение за мышью + привязка к сетке
    svg.addEventListener('mousemove', function (e) {
        const r = svg.getBoundingClientRect();
        px = e.clientX - r.left;
        py = e.clientY - r.top;
        drawCrosshair();
    });
    svg.addEventListener('mouseleave', function () {
        px = py = null;
        crosshair.classList.remove('on');
    });

    window.addEventListener('resize', apply);
    svg.addEventListener('mousedown', function (e) {
        if (e.button === 1) {   // клик колеса — сброс зума к 1:1 (физический масштаб)
            const r = svg.getBoundingClientRect();
            const cx = (px !== null) ? px : r.width / 2;
            const cy = (py !== null) ? py : r.height / 2;
            setScale(ZOOM1, cx, cy);
            e.preventDefault();
            return;
        }
        // передать фокус webview целиком и канвасу (для отслеживания клавиш)
        window.focus();
        svg.focus();
    });

    // ---- разбор и рендер формата ved ----
    const NS = 'http://www.w3.org/2000/svg';
    const drawing = document.getElementById('drawing');

    // единицы длины -> мм (px зависит от физического разрешения экрана).
    // линейные единицы (unit.linear) с десятичными приставками СИ (unit/suffix):
    // "mm" = m(meter) + m(milli) = 1 mm, "mil"/"in"/"m" — базовые единицы.
    const LINEAR_MM = { mil: 0.0254, in: 25.4, m: 1000 };
    const UNIT_SUFFIX = { p: 1e-12, n: 1e-9, u: 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };
    function toMM(v, unit) {
        if (unit === 'px') return v / MM_PX;
        if (LINEAR_MM[unit] != null) return v * LINEAR_MM[unit];
        const base = LINEAR_MM[unit.slice(0, -1)];
        const sfx = UNIT_SUFFIX[unit.slice(-1)];
        if (base != null && sfx != null) return v * base * sfx;
        return null;
    }

    // цвет #RGB / #RGBA: 4 бита на канал (R4G4B4A4)
    function parseColor(s) {
        const m = /^#([0-9a-fA-F]{3,4})$/.exec(s.trim());
        if (!m) return null;
        const h = m[1];
        const c = (ch) => parseInt(ch, 16) * 17; // 4bit (0..15) -> 0..255
        const a = (h.length === 4) ? parseInt(h[3], 16) / 15 : 1;
        return { kind: 'color', r: c(h[0]), g: c(h[1]), b: c(h[2]), a: a };
    }

    // длина с единицей: "<number><unit>", unit = px|mil|in|m + приставки СИ
    // (напр. "10mm" — 10 миллиметров, "5mil", "1in")
    function parseLength(s) {
        const m = /^([0-9]+(?:\\.[0-9]+)?(?:[eE][-+]?\\d+)?)\\s*([a-zA-Z]+)$/.exec(s.trim());
        if (!m) return null;
        const mm = toMM(parseFloat(m[1]), m[2]);
        if (mm == null) return null;
        return { kind: 'length', mm: mm };
    }

    function isPt(v) { return v && typeof v === 'object' && typeof v.x === 'number' && typeof v.y === 'number'; }
    function isLen(v) { return v && typeof v === 'object' && v.kind === 'length'; }
    // числовое значение величины: число либо длина (мм)
    function num(v) { if (isLen(v)) return v.mm; if (typeof v !== 'number') throw new Error('ожидалось число'); return v; }
    function v2n(v) { return isLen(v) ? v.mm : v; }
    // точка: point / число (обе координаты равны, с единицей по умолчанию) /
    // длина с единицей (x=y=мм)
    function pt(v, defUnit) {
        if (isPt(v)) return v;
        if (typeof v === 'number') { const n = defUnit ? v * defUnit : v; return { x: n, y: n }; }
        if (isLen(v)) return { x: v.mm, y: v.mm };
        throw new Error('ожидалась точка');
    }
    // ширина линии: длина (мм) либо число (единица по умолчанию, иначе px)
    function lwMM(v, defUnit) {
        if (isLen(v)) return v.mm;
        if (typeof v === 'number') return defUnit ? v * defUnit : v / MM_PX;
        return null;
    }
    function addVal(a, b) { if (isPt(a) || isPt(b)) { const A = pt(a), B = pt(b); return { x: A.x + B.x, y: A.y + B.y }; } return v2n(a) + v2n(b); }
    function subVal(a, b) { if (isPt(a) || isPt(b)) { const A = pt(a), B = pt(b); return { x: A.x - B.x, y: A.y - B.y }; } return v2n(a) - v2n(b); }
    function mulVal(a, b) { if (isPt(a)) { const n = num(b); return { x: a.x * n, y: a.y * n }; } if (isPt(b)) { const n = num(a); return { x: b.x * n, y: b.y * n }; } return v2n(a) * v2n(b); }
    function divVal(a, b) { if (isPt(a)) { const n = num(b); return { x: a.x / n, y: a.y / n }; } return v2n(a) / v2n(b); }

    function tokenize(s) {
        // число с необязательным суффиксом-единицей ("300mil", "10mm") — единый
        // токен: единица «приклеена» к числу и не является отдельным идентификатором
        return s.match(/#[0-9a-fA-F]{3,4}(?![0-9a-fA-F])|"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\\d+(?:\\.\\d+)?(?:[eE][-+]?\\d+)?[A-Za-z]*|[A-Za-z_]\\w*|@|[+\\-*/()]/g) || [];
    }

    // вычислить выражение: числа, точки x@y, + - * /, pi/e, переменные.
    // defUnit — единица по умолчанию (мм на 1 единицу) для безразмерных координат
    function evaluate(tokens, env, defUnit) {
        const du = defUnit || null;
        let i = 0;
        const peek = () => tokens[i];
        const next = () => tokens[i++];
        function expect(tok) { const t = next(); if (t !== tok) throw new Error('ожидалось "' + tok + '"'); }
        function primary() {
            const t = next();
            if (t === undefined) throw new Error('неожиданный конец выражения');
            if (t === '(') { const v = expr(); expect(')'); return v; }
            if (t === '-') { const v = primary(); if (isLen(v)) return { kind: 'length', mm: -v.mm }; if (typeof v !== 'number') throw new Error('унарный минус только для чисел'); return -v; }
            if (t === '+') return primary();
            if (t[0] === '#') { const c = parseColor(t); if (c) return c; throw new Error('неверный цвет: ' + t); }
            if (t[0] === '"' || t[0] === "'") return t.slice(1, -1);
            // число, возможно с единицей ("300mil", "10mm"): явная единица ->
            // длина (мм); число без единицы -> безразмерное число (для координат
            // и размеров применяется единица по умолчанию блока: coord/len)
            if (/^\\d/.test(t)) {
                const l = parseLength(t);
                if (l) return l;
                if (/[A-Za-z]/.test(t)) throw new Error('неизвестная единица: ' + t);
                return parseFloat(t);
            }
            if (t === 'pi') return Math.PI;
            if (t === 'e') return Math.E;
            if (t in env) return env[t];
            throw new Error('неизвестный идентификатор: ' + t);
        }
        // координата точки: явная длина -> мм; число -> единица по умолчанию du
        function coord(v) {
            if (isLen(v)) return v.mm;
            if (typeof v === 'number') return du ? v * du : v;
            throw new Error('ожидалась координата');
        }
        function point() {
            let a = primary();
            while (peek() === '@') { next(); a = { x: coord(a), y: coord(primary()) }; }
            return a;
        }
        function mul() {
            let a = point();
            while (peek() === '*' || peek() === '/') {
                const op = next(); const b = point();
                a = (op === '*') ? mulVal(a, b) : divVal(a, b);
            }
            return a;
        }
        function expr() {
            let a = mul();
            while (peek() === '+' || peek() === '-') {
                const op = next(); const b = mul();
                a = (op === '+') ? addVal(a, b) : subVal(a, b);
            }
            return a;
        }
        const v = expr();
        if (i < tokens.length) throw new Error('лишние токены: ' + tokens.slice(i).join(' '));
        return v;
    }

    // значение аргумента: цвет, длина, либо выражение (с единицей по умолчанию)
    function evalValue(s, env, defUnit) {
        const str = String(s).trim();
        const c = parseColor(str); if (c) return c;
        const l = parseLength(str); if (l) return l;
        return evaluate(tokenize(str), env, defUnit);
    }

    // разбить строку на элементы по разделителям верхнего уровня (напр. запятая
    // или пробел), не трогая вложенные скобки и строки в кавычках
    function splitTopLevel(str, seps) {
        const out = [];
        const s = String(str);
        let buf = '';
        let depth = 0;
        for (let i = 0; i < s.length; i++) {
            const c = s[i];
            if (c === '"' || c === "'") {
                const q = c;
                buf += c;
                i++;
                while (i < s.length) {
                    buf += s[i];
                    if (s[i] === '\\\\' && i + 1 < s.length) { buf += s[i + 1]; i += 2; continue; }
                    if (s[i] === q) { i++; break; }
                    i++;
                }
                continue;
            }
            if (c === '[' || c === '(' || c === '{') { depth++; buf += c; continue; }
            if (c === ']' || c === ')' || c === '}') { depth--; buf += c; continue; }
            if (depth === 0 && seps.indexOf(c) >= 0) {
                const t = buf.trim();
                buf = '';
                if (t) out.push(t);
                continue;
            }
            buf += c;
        }
        const t = buf.trim();
        if (t) out.push(t);
        return out;
    }

    // аргументы: "name: value" (struct) и/или позиционные через запятую (tuple).
    // Позиционная часть — всё до первого "name:" (например "line p1, p2 color: #f00").
    // Скобочная форма "[ p1 p2 ... ]" задаёт позиционные аргументы списком
    // (в т.ч. в несколько строк), напр. "pline [ p1 p2 p3 ]".
    function parseArgs(s) {
        const re = /([A-Za-z_]\\w*)\\s*:/g;
        const marks = [];
        let m;
        while ((m = re.exec(s))) marks.push({ name: m[1], start: m.index, end: re.lastIndex });
        const named = {};
        let leading = s;
        if (marks.length) {
            leading = s.slice(0, marks[0].start);
            for (let k = 0; k < marks.length; k++) {
                const vs = marks[k].end;
                const ve = (k + 1 < marks.length) ? marks[k + 1].start : s.length;
                named[marks[k].name] = s.slice(vs, ve).trim();
            }
        }
        leading = leading.trim();
        const bm = /^\\[([\\s\\S]*)\\]$/.exec(leading);
        const positional = bm ? splitTopLevel(bm[1], ',\\t\\n ')
                              : splitTopLevel(leading, ',');
        return { named: named, positional: positional };
    }

    const SHAPE_TYPES = { point: 1, line: 1, pline: 1, arc: 1, circle: 1, rect: 1, pin: 1, layer: 1 };
    // размер шрифта атрибутов и шаг их вертикального расположения (мм)
    const FONT_MM = 1.27, TEXT_STEP_MM = 2.0;
    // минимальный отступ изображения атрибута от bbox геометрии символа (мм)
    const ATTR_MARGIN_MM = 1.0;
    // кегль текста по ГОСТ 2.304-81 — это высота ПРОПИСНЫХ букв (мм). В шрифте
    // GOST Type A высота прописных составляет лишь 652/1024 em (sCapHeight /
    // unitsPerEm), поэтому номинальный размер ГОСТ пересчитывается в SVG
    // font-size (em) домножением на обратный коэффициент: без этого текст
    // отображается мельче заданного (напр. 3.5 мм -> ~2.2 мм).
    const FONT_CAP_EM = 652 / 1024;  // высота прописных в долях em (метрики шрифта)
    const FONT_EM = 1 / FONT_CAP_EM; // номинальный размер ГОСТ -> em (≈1.571)

    // длина: значение с единицей (мм) либо число (единица по умолчанию, иначе мм)
    function len(v, defUnit) {
        if (isLen(v)) return v.mm;
        if (typeof v === 'number') return defUnit ? v * defUnit : v;
        throw new Error('ожидалась длина или число');
    }

    // дуга эллипса (овал) по двум концевым точкам p1,p2 и высоте прогиба h.
    // Хорда p1->p2 — большая ось овала (её полуось a = |p2-p1|/2), высота
    // прогиба h — малая полуось (b = h) по нормали к хорде. Прогиб
    // откладывается по нормали: h>0 — по левой нормали (в математических
    // координатах, +Y вверх), h<0 — по правой. Концы овала имеют вертикальные
    // касательные, поэтому последовательные овалы (обмотка катушки) стыкуются
    // гладко. Возвращает фигуру kind:'arc' с центром (середина хорды),
    // полуосями a/b и точками полилинии (для отрисовки/bbox).
    function makeArc(p1, p2, h) {
        const dx = p2.x - p1.x, dy = p2.y - p1.y;
        const c = Math.hypot(dx, dy);
        const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
        const a = c / 2;         // большая полуось (вдоль хорды)
        const b = h || 0;        // малая полуось (прогиб по нормали)
        if (c < 1e-12 || !h) {   // вырожденный овал -> прямой отрезок
            return { kind: 'arc', from: p1, to: p2, h: b,
                     center: { x: mx, y: my }, a: a, b: b,
                     points: [{ x: p1.x, y: p1.y }, { x: p2.x, y: p2.y }] };
        }
        const ux = dx / c, uy = dy / c;
        const nx = -uy, ny = ux; // левая нормаль к хорде
        const N = 64, points = [];
        // параметр phi: pi -> 0 (p1 -> вершина -> p2);
        // P(phi) = M + a*cos(phi)*u + b*sin(phi)*n
        for (let i = 0; i <= N; i++) {
            const phi = Math.PI * (1 - i / N);
            const ca = a * Math.cos(phi), sb = b * Math.sin(phi);
            points.push({ x: mx + ca * ux + sb * nx,
                          y: my + ca * uy + sb * ny });
        }
        return { kind: 'arc', from: p1, to: p2, h: b,
                 center: { x: mx, y: my }, a: a, b: b, points: points };
    }

    function buildShape(type, args, env, defUnit) {
        const a = {};
        for (const k in args.named) {
            const raw = String(args.named[k]).trim();
            // align — атрибут-ключевое слово (center/corner), не выражение:
            // без этого "center" трактуется как неизвестный идентификатор
            if (k === 'align') { a[k] = raw; continue; }
            // layer — ссылка на слой: переменная (draw) либо имя слоя (ports)
            if (k === 'layer') {
                a[k] = /^['"]/.test(raw) ? evalValue(raw, env, defUnit)
                                         : ((raw in env) ? env[raw] : raw);
                continue;
            }
            a[k] = evalValue(args.named[k], env, defUnit);
        }
        // позиционная часть как одно выражение; для line/pline/arc она — список
        // точек, поэтому вычисляется отдельно в своём case (иначе "лишние токены")
        const p = (type === 'pline' || type === 'arc' || type === 'line') ? [] : args.positional.map((x) => evalValue(x, env, defUnit));
        // необязательные атрибуты shape { color, lw, layer, rot }
        const attrs = (sh) => {
            if (a.color) sh.color = a.color;
            if (a.lw != null) sh.lw = lwMM(a.lw, defUnit);
            if (a.layer) sh.layer = (typeof a.layer === 'string' && env[a.layer]) ? env[a.layer] : a.layer;
            if (a.rot != null) sh.rot = num(a.rot);   // угол поворота, градусы (CW+)
            return sh;
        };
        switch (type) {
            case 'point':
                return attrs(p.length ? { kind: 'point', x: len(p[0], defUnit), y: len(p[1], defUnit) }
                                      : { kind: 'point', x: len(a.x, defUnit), y: len(a.y, defUnit) });
            case 'line': {
                // концевые точки — позиционно через пробел ("line p1 p2") либо
                // запятую ("line p1, p2"); иначе — именованные from:/to:
                const toks = [];
                for (const chunk of args.positional)
                    for (const tk of String(chunk).split(/\\s+/)) if (tk) toks.push(tk);
                return attrs(toks.length >= 2
                    ? { kind: 'line', from: pt(evalValue(toks[0], env, defUnit), defUnit),
                                     to: pt(evalValue(toks[1], env, defUnit), defUnit) }
                    : { kind: 'line', from: pt(a.from, defUnit), to: pt(a.to, defUnit) });
            }
            case 'circle':
                return attrs(p.length ? { kind: 'circle', center: pt(p[0], defUnit), radius: len(p[1], defUnit) }
                                      : { kind: 'circle', center: pt(a.center || a.at, defUnit), radius: len(a.radius, defUnit) });
            case 'arc': {
                // дуга: концевые точки — позиционно (через пробел) либо from:/to:,
                // высота прогиба — h: (sagitta; знак задаёт сторону прогиба)
                const toks = [];
                for (const chunk of args.positional)
                    for (const tk of String(chunk).split(/\\s+/)) if (tk) toks.push(tk);
                const p1 = toks.length ? pt(evalValue(toks[0], env, defUnit), defUnit)
                                       : pt(a.from, defUnit);
                const p2 = toks.length > 1 ? pt(evalValue(toks[1], env, defUnit), defUnit)
                                           : pt(a.to, defUnit);
                return attrs(makeArc(p1, p2, len(a.h, defUnit)));
            }
            case 'rect': {
                // прямоугольник: "rect w: h: [at:] [align:center|corner]"
                const w = len(a.w, defUnit), h = len(a.h, defUnit);
                const c = a.at ? pt(a.at, defUnit) : (a.center ? pt(a.center, defUnit) : { x: 0, y: 0 });
                const centered = (a.align === undefined) || (a.align === 'center');
                const x0 = centered ? c.x - w / 2 : c.x;
                const y0 = centered ? c.y - h / 2 : c.y;
                return attrs({ kind: 'rect', x: x0, y: y0, w: w, h: h });
            }
            case 'pin': {
                // вывод/порт символа: маркер-точка (позиция из tuple или pos:/at:/x:,y:)
                const pos = p.length ? pt(p[0], defUnit)
                                     : (a.pos ? pt(a.pos, defUnit) : (a.at ? pt(a.at, defUnit) : { x: len(a.x, defUnit), y: len(a.y, defUnit) }));
                return attrs({ kind: 'point', x: pos.x, y: pos.y });
            }
            case 'pline': {
                // полилиния: последовательность точек через пробел или запятую,
                // напр. "pline -200@0 -150@2mm" либо "pline p1, p2, p3"
                const pts = [];
                for (const chunk of args.positional)
                    for (const tok of String(chunk).split(/\\s+/))
                        if (tok) pts.push(pt(evalValue(tok, env, defUnit), defUnit));
                return attrs({ kind: 'pline', points: pts });
            }
            case 'layer':
                return { kind: 'layer', name: a.name, color: a.color || null,
                         lw: lwMM(a.lw, defUnit),
                         font: (a.font != null) ? len(a.font, defUnit) : null };
            default:
                throw new Error('неизвестный тип: ' + type);
        }
    }

    // индекс ']', закрывающей объемлющий вариант '[' (глубина начинается с 1).
    // Учитывает вложенные скобки фигур ("pline [ ... ]") и строки в кавычках.
    function findVariantClose(body) {
        let depth = 1;
        const s = String(body);
        for (let i = 0; i < s.length; i++) {
            const c = s[i];
            if (c === '"' || c === "'") {
                const q = c;
                i++;
                while (i < s.length) {
                    if (s[i] === '\\\\') { i += 2; continue; }
                    if (s[i] === q) break;
                    i++;
                }
                continue;
            }
            if (c === '[') depth++;
            else if (c === ']') { depth--; if (depth === 0) return i; }
        }
        return -1;
    }

    // разбить текст со списком фигур на отдельные спецификации. Разделители —
    // запятая и перевод строки на верхнем уровне вложенности; скобки фигур
    // ("pline [ p1 p2 ]") и строки в кавычках разделителями не являются, поэтому
    // многострочная запись фигуры остаётся одной спецификацией. Новая фигура
    // начинается с имени типа фигуры, иначе фрагмент дополняет предыдущую
    // спецификацию (позиционные аргументы tuple, напр. "line p1, p2").
    function splitShapeSpecs(str) {
        const specs = [];
        const push = (t) => {
            const m = /^([A-Za-z_]\\w*)/.exec(t);
            if (m && SHAPE_TYPES[m[1]] && specs.length) specs.push(t);
            else if (!specs.length) specs.push(t);
            else specs[specs.length - 1] += ', ' + t;
        };
        const s = String(str);
        let buf = '';
        let depth = 0;
        for (let i = 0; i < s.length; i++) {
            const c = s[i];
            if (c === '"' || c === "'") {
                const q = c;
                buf += c;
                i++;
                while (i < s.length) {
                    buf += s[i];
                    if (s[i] === '\\\\' && i + 1 < s.length) { buf += s[i + 1]; i += 2; continue; }
                    if (s[i] === q) { i++; break; }
                    i++;
                }
                continue;
            }
            if (c === '[') { depth++; buf += c; continue; }
            if (c === ']') { depth--; buf += c; continue; }
            if (depth === 0 && (c === ',' || c === '\\n')) {
                const t = buf.trim();
                buf = '';
                if (t) push(t);
                continue;
            }
            buf += c;
        }
        const t = buf.trim();
        if (t) push(t);
        return specs;
    }

    // фигуры варианта: одна или несколько строк с фигурами (в т.ч. списком в
    // одной строке). Строка "layer:<name>" задаёт слой по умолчанию для
    // последующих фигур варианта (аналог общей геометрии блока).
    function parseVariantShapes(lines, env, defUnit) {
        const out = [];
        let layer = null;
        for (const spec of splitShapeSpecs(lines.join('\\n'))) {
            const lm = /^layer\\s*:\\s*([A-Za-z_]\\w*)\\s*$/.exec(spec);
            if (lm) { layer = env[lm[1]] || lm[1]; continue; }
            const cm = /^([A-Za-z_]\\w*)\\s*([\\s\\S]*)$/.exec(spec);
            let sh = null;
            if (cm && SHAPE_TYPES[cm[1]]) sh = buildShape(cm[1], parseArgs(cm[2]), env, defUnit);
            else { const v = evalValue(spec, env, defUnit); if (v && v.kind) sh = v; }
            if (sh && sh.kind !== 'layer') {
                if (layer != null && sh.layer == null) sh.layer = layer;
                out.push(sh);
            }
        }
        return out;
    }

    // Образцы графики НЕ встроены в код: директива "sample: <name>"
    // отрисовывает геометрию блока <name>, определённого в самом .ved-файле.

    // разбор одного исходника ved в общие env (переменные: слои и т.п.) и
    // blocks (геометрия блоков). Возвращает фигуры верхнего уровня; при lib=true
    // результат (рисунок) не используется — библиотека даёт только определения.
    //
    // - фигуры верхнего уровня идут в основной рисунок;
    // - фигуры внутри блоков "name : type { ... }" / "name { ... }" — геометрия
    //   блока, рисуется только по директиве "sample: <name>";
    // - директива "sample: <name>" добавляет в рисунок геометрию блока <name>.
    function parseSource(src, env, blocks, lib, units, variants, blockAttrs, attrDefs) {
        units = units || {};        // блок -> единица по умолчанию (default_unit)
        variants = variants || {};  // блок -> варианты графики (variant { ... })
        blockAttrs = blockAttrs || {};  // блок -> значения атрибутов (key = value)
        attrDefs = attrDefs || {};      // имя атрибута -> { visible, layer }
        const blockMeta = {};           // блок -> поля объявления (visible:, layer:)
        // по завершении блока: если он объявлял visible:, это тип атрибута —
        // запоминаем видимость и слой по умолчанию для его атрибутов
        function finalizeAttrDef(name) {
            const meta = blockMeta[name];
            if (meta && 'visible' in meta)
                attrDefs[name] = { visible: meta.visible === true, layer: meta.layer || null };
        }
        const shapes = [];
        const stack = [];       // стек открытых блоков (вложенность)
        const vstack = [];      // стек открытых variant-блоков (внутри блока)
        let sampleList = null;  // накопление многострочного списка "sample: [ ... ]"
        let varList = null;     // накопление многострочного варианта "name: [ ... ]"
        let inBlock = false;    // внутри блочного комментария /* ... */
        const groups = [];      // стек групп "[ ... ]": { layer, shapes }
        // целевой список для добавляемых фигур: текущая группа, иначе геометрия
        // активного блока, иначе фигуры верхнего уровня
        function pushTarget() {
            if (groups.length) return groups[groups.length - 1].shapes;
            return stack.length ? blocks[stack[stack.length - 1]] : shapes;
        }
        // эффективные (унаследованные) атрибуты объемлющих групп:
        // внешние -> внутренние (внутренние перекрывают внешние)
        function groupAttrs() {
            const a = {};
            for (const g of groups) for (const k in g.attrs) a[k] = g.attrs[k];
            return a;
        }
        // ссылки на унаследованные атрибуты по имени: одиночное имя атрибута
        // в спецификации фигуры ("line ... layer", "arc ... h") разворачивается
        // в "name:value" из объемлющего контейнера (значение подставляется как есть)
        function substGroupAttrs(spec, attrs) {
            let s = String(spec);
            for (const k in attrs) {
                const re = new RegExp('(^|[^A-Za-z0-9_])' + k + '(?![A-Za-z0-9_:=])', 'g');
                s = s.replace(re, (m, pre) => pre + k + ':' + attrs[k]);
            }
            return s;
        }
        // добавить директиву "sample:" — образец блока, возможно с вариантом
        // ("name" либо "name/variant") и смещением позиции ("x:.."/"y:..")
        function addSample(spec) {
            if (lib) return;
            const toks = String(spec).trim().split(/[\\s,]+/).filter((t) => t.length);
            if (!toks.length) return;
            const nm = /^([A-Za-z_]\\w*)(?:[./]([A-Za-z_]\\w*))?$/.exec(toks[0]);
            if (!nm) return;
            // смещения позиции берут единицу образца (default_unit блока),
            // иначе — единицу текущего контекста; явная единица ("y:300mil") важнее
            const bu = units[nm[1]] || (stack.length ? units[stack[stack.length - 1]] : null);
            const du = bu ? toMM(1, bu) : null;
            const sample = { kind: 'sample', name: nm[1], variant: nm[2] || null, x: 0, y: 0 };
            for (let i = 1; i < toks.length; i++) {
                const om = /^([xy])\\s*:\\s*(.+)$/.exec(toks[i]);
                if (!om) continue;
                let v = evalValue(om[2], env, du);
                // безразмерное число -> единица блока (явная единица "y:300mil" важнее)
                if (typeof v === 'number' && du) v = v * du;
                sample[om[1]] = num(v);
            }
            pushTarget().push(sample);
        }
        for (let ln of String(src).split(/\\r?\\n/)) {
            // комментарии: '//' до конца строки и блочный '/* ... */'.
            // '#' использовать запрещено — он зарезервирован под цвет #RGB/#RGBA
            if (inBlock) {
                const e = ln.indexOf('*/');
                if (e < 0) continue;        // строка целиком внутри комментария
                ln = ln.slice(e + 2);
                inBlock = false;
            }
            ln = ln.replace(/\\/\\/[^\\n]*/g, '');
            const b = ln.indexOf('/*');
            if (b >= 0) {
                const e = ln.indexOf('*/', b + 2);
                if (e < 0) { inBlock = true; ln = ln.slice(0, b); }
                else ln = ln.slice(0, b) + ln.slice(e + 2);
            }
            ln = ln.trim();
            if (!ln) continue;
            try {
                // накопление многострочного списка образцов "sample: [ ... ]"
                // (запись на строку: "name[/variant] [x:..] [y:..]")
                if (sampleList) {
                    const e = ln.indexOf(']');
                    if (e < 0) { sampleList.push(ln); continue; }
                    sampleList.push(ln.slice(0, e));
                    for (const n of sampleList.join('\\n').split(/[,\\n]/)) if (n.trim()) addSample(n);
                    sampleList = null;
                    continue;
                }
                // вариант графики блока: "variant { ... }"
                if (/^variant\\s*\\{\\s*$/.test(ln) && stack.length) {
                    const blk = stack[stack.length - 1];
                    vstack.push(blk);
                    if (!variants[blk]) variants[blk] = { default: null, shapes: {} };
                    continue;
                }
                // открытие блока: "name : type {" либо "name {"
                const bm = /^([A-Za-z_]\\w*)\\s*(?::\\s*([A-Za-z_][\\w.]*))?\\s*\\{\\s*$/.exec(ln);
                if (bm) {
                    // новое определение блока перекрывает библиотечное
                    blocks[bm[1]] = [];
                    delete variants[bm[1]];
                    blockAttrs[bm[1]] = {};
                    blockMeta[bm[1]] = {};
                    // единица по умолчанию наследуется от базового типа (: symbol)
                    // либо от включающего блока; default_unit: переопределяет ниже
                    const parent = stack.length ? units[stack[stack.length - 1]] : null;
                    const base = bm[2] ? units[bm[2]] : null;
                    units[bm[1]] = base || parent || null;
                    stack.push(bm[1]);
                    continue;
                }
                // закрытие блока или варианта: "}"
                if (/^\\}\\s*;?\\s*$/.test(ln)) {
                    if (vstack.length) { vstack.pop(); continue; }
                    const blk = stack.pop();
                    if (blk) finalizeAttrDef(blk);
                    continue;
                }
                // внутри variant: "name: [shape, ...]" и "default: name"
                if (vstack.length) {
                    const blk = vstack[vstack.length - 1];
                    const u = units[blk];
                    const du = u ? toMM(1, u) : null;
                    // накопление многострочного варианта "name: [ ... ]":
                    // закрывающая ']' ищется по балансу скобок (вложенные скобки
                    // фигур, напр. "pline [ ... ]", вариант не закрывают)
                    if (varList) {
                        varList.lines.push(ln);
                        const body = varList.lines.join('\\n');
                        const close = findVariantClose(body);
                        if (close < 0) continue;
                        variants[blk].shapes[varList.name] = parseVariantShapes([body.slice(0, close)], env, du);
                        varList = null;
                        continue;
                    }
                    const dm = /^default\\s*:\\s*([A-Za-z_]\\w*)\\s*$/.exec(ln);
                    if (dm) { variants[blk].default = dm[1]; continue; }
                    const vm = /^([A-Za-z_]\\w*)\\s*:\\s*\\[([\\s\\S]*)$/.exec(ln);
                    if (vm) {
                        const close = findVariantClose(vm[2]);
                        if (close >= 0)
                            variants[blk].shapes[vm[1]] = parseVariantShapes([vm[2].slice(0, close)], env, du);
                        else
                            varList = { name: vm[1], lines: vm[2].trim() ? [vm[2]] : [] };
                        continue;
                    }
                    continue;   // прочие строки внутри variant игнорируются
                }
                // группировка фигур "[ ... ]" (грамматика group): директивы
                // "attr: value" внутри группы наследуются всеми фигурами группы
                // (напр. "[ layer:draw ... ]" или "[ h:+50 ... ]"); вложенные
                // группы поддерживаются стеком, внутренние атрибуты перекрывают
                // открытие группы: "[" (возможно, с содержимым в той же строке,
                // напр. "[ h:+50"): остаток строки обрабатывается ниже
                if (/^\\[/.test(ln)) {
                    groups.push({ attrs: {}, shapes: [] });
                    ln = ln.slice(1).trim();
                    if (!ln) continue;
                }
                if (groups.length) {
                    // закрытие группы: перенести фигуры в родительскую группу
                    // (или в геометрию блока/рисунок)
                    if (/^\\]\\s*;?\\s*$/.test(ln)) {
                        const g = groups.pop();
                        const target = groups.length ? groups[groups.length - 1].shapes
                                                     : (stack.length ? blocks[stack[stack.length - 1]] : shapes);
                        for (const sh of g.shapes) target.push(sh);
                        continue;
                    }
                    // директивы-атрибуты группы: "name = value" либо "name: value"
                    // (кроме фигур и прочих директив) наследуются фигурами
                    const ga = /^([A-Za-z_]\\w*)\\s*([:=])\\s*([\\s\\S]*)$/.exec(ln);
                    if (ga && !/^(line|arc|pline|point|circle|rect|pin|sample|variant|default_unit)$/.test(ga[1])) {
                        groups[groups.length - 1].attrs[ga[1]] = ga[3].trim();
                        continue;
                    }
                    // прочие строки (фигуры) обрабатываются ниже обычным путём
                }
                // директива "sample: <name>[/<variant>]" либо список "sample: [ ... ]"
                // вставляет геометрию блока в текущую позицию рисунка
                const sm = /^sample\\s*:\\s*([\\s\\S]*)$/.exec(ln);
                if (sm) {
                    let body = sm[1].trim();
                    if (body.charAt(0) === '[') {
                        body = body.slice(1);
                        const e = body.indexOf(']');
                        if (e < 0) sampleList = [body];
                        else for (const n of body.slice(0, e).split(',')) if (n.trim()) addSample(n);
                    } else {
                        addSample(body);
                    }
                    continue;
                }
                // единица по умолчанию для координат и размеров текущего блока
                // (default_unit: mil) — применяется к безразмерным числам
                const dum = /^default_unit\\s*:\\s*([A-Za-z_]\\w*)\\s*$/.exec(ln);
                if (dum) {
                    if (stack.length) units[stack[stack.length - 1]] = dum[1];
                    continue;
                }
                // метаданные/поля вида "key: value" (description:, inherit:, ...) —
                // не геометрия и не выражение: пропускаем. Поля visible:/layer:
                // внутри блока задают видимость и слой типа атрибута
                const km = /^([A-Za-z_]\\w*)\\s*:\\s*([\\s\\S]*)$/.exec(ln);
                if (km) {
                    if (stack.length && (km[1] === 'visible' || km[1] === 'layer')) {
                        const blk = stack[stack.length - 1];
                        blockMeta[blk] = blockMeta[blk] || {};
                        if (km[1] === 'visible') {
                            const t = km[2].trim();
                            if (/^(true|false)$/.test(t)) blockMeta[blk].visible = (t === 'true');
                        } else {
                            blockMeta[blk].layer = km[2].trim().replace(/^['"]|['"]$/g, '');
                        }
                    }
                    if (!SHAPE_TYPES[km[1]]) continue;
                }
                let name = null, rest = ln;
                const am = /^([A-Za-z_]\\w*)\\s*=\\s*([\\s\\S]+)$/.exec(ln);
                if (am) { name = am[1]; rest = am[2].trim(); }
                const cm = /^([A-Za-z_]\\w*)\\s*([\\s\\S]*)$/.exec(rest);
                // единица по умолчанию активного блока -> мм на 1 единицу
                const curUnit = stack.length ? units[stack[stack.length - 1]] : null;
                const defUnit = curUnit ? toMM(1, curUnit) : null;
                if (cm && SHAPE_TYPES[cm[1]]) {
                    // унаследованные атрибуты объемлющих групп (внешние -> внутренние)
                    const gattrs = groupAttrs();
                    // ссылки по имени ("line ... layer", "arc ... h") -> "name:value"
                    const spec = groups.length ? substGroupAttrs(cm[2], gattrs) : cm[2];
                    const sargs = parseArgs(spec);
                    // собственные именованные аргументы фигуры имеют приоритет
                    for (const k in gattrs) if (sargs.named[k] == null) sargs.named[k] = gattrs[k];
                    const value = buildShape(cm[1], sargs, env, defUnit);
                    if (name) env[name] = value;
                    const list = Array.isArray(value) ? value : [value];
                    const target = pushTarget();
                    for (const sh of list) if (sh && sh.kind !== 'layer') target.push(sh);
                } else {
                    const value = evalValue(rest, env, defUnit);
                    if (name) {
                        env[name] = value;
                        // присваивание "key = value" внутри блока — значение
                        // атрибута блока (видимость определяется типом атрибута)
                        if (stack.length && (typeof value === 'string' || typeof value === 'number')) {
                            const blk = stack[stack.length - 1];
                            blockAttrs[blk] = blockAttrs[blk] || {};
                            blockAttrs[blk][name] = value;
                        }
                    }
                }
            } catch (err) {
                // для библиотечных файлов ошибки не засоряют консоль
                if (!lib) console.warn('ved: ' + ln + ' — ' + err.message);
            }
        }
        // образцы: развернуть геометрию блоков НА МЕСТЕ их директив,
        // сохраняя порядок спецификации примитивов в .ved
        return lib ? shapes : resolveSamples(shapes, blocks, variants, blockAttrs, attrDefs, env, 0);
    }

    // смещение фигуры на (dx, dy) в мм (позиционирование образцов в рисунке)
    function translateShape(s, dx, dy) {
        if (!dx && !dy) return s;
        const t = Object.assign({}, s);
        if (s.kind === 'line') {
            t.from = { x: s.from.x + dx, y: s.from.y + dy };
            t.to = { x: s.to.x + dx, y: s.to.y + dy };
        } else if (s.kind === 'pline') {
            t.points = s.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
        } else if (s.kind === 'arc') {
            t.from = { x: s.from.x + dx, y: s.from.y + dy };
            t.to = { x: s.to.x + dx, y: s.to.y + dy };
            t.center = { x: s.center.x + dx, y: s.center.y + dy };
            t.points = s.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
        } else if (s.kind === 'circle') {
            t.center = { x: s.center.x + dx, y: s.center.y + dy };
        } else if (s.kind === 'rect' || s.kind === 'point' || s.kind === 'text') {
            t.x = s.x + dx; t.y = s.y + dy;
        }
        return t;
    }

    // bbox ГЕОМЕТРИИ набора фигур (мм): текстовые атрибуты не учитываются —
    // bbox описывает сам рисунок символа, от которого откладывается отступ.
    // Возвращает { minx, miny, maxx, maxy } либо null, если геометрии нет.
    function shapesBBox(list) {
        let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
        for (const s of list) {
            let pts = [];
            if (s.kind === 'line') pts = [s.from, s.to];
            else if (s.kind === 'pline') pts = s.points;
            else if (s.kind === 'arc') pts = s.points;
            else if (s.kind === 'rect') pts = [{ x: s.x, y: s.y }, { x: s.x + s.w, y: s.y + s.h }];
            else if (s.kind === 'circle') pts = [{ x: s.center.x - s.radius, y: s.center.y - s.radius },
                                                 { x: s.center.x + s.radius, y: s.center.y + s.radius }];
            else if (s.kind === 'point') pts = [{ x: s.x, y: s.y }];
            for (const p of pts) {
                minx = Math.min(minx, p.x); miny = Math.min(miny, p.y);
                maxx = Math.max(maxx, p.x); maxy = Math.max(maxy, p.y);
            }
        }
        if (!isFinite(minx)) return null;
        return { minx: minx, miny: miny, maxx: maxx, maxy: maxy };
    }

    // текстовые фигуры видимых атрибутов блока: атрибут виден, если его тип
    // объявлен с visible:true (напр. refdes в symbol.ved). Значения берутся из
    // присваиваний "key = value" внутри блока, слой — из объявления типа атрибута.
    // Атрибуты размещаются НАД bbox геометрии (box) с отступом не менее
    // ATTR_MARGIN_MM: изображение атрибута не подходит к bbox ближе 1 мм.
    // Несколько атрибутов укладываются в столбик вверх с шагом TEXT_STEP_MM.
    function attrTextShapes(name, attrs, attrDefs, env, box) {
        const a = attrs[name];
        if (!a) return [];
        const out = [];
        let i = 0;
        for (const k in a) {
            const def = attrDefs[k];
            if (!def || def.visible !== true) continue;
            const v = a[k];
            if (typeof v !== 'string' && typeof v !== 'number') continue;
            const layer = (def.layer && env[def.layer]) || def.layer || null;
            // по горизонтали — по центру bbox геометрии; по вертикали — отсчёт
            // вверх от верхней грани bbox, начиная с отступа ATTR_MARGIN_MM
            const x = box ? (box.minx + box.maxx) / 2 : 0;
            const y0 = box ? box.maxy + ATTR_MARGIN_MM : 0;
            out.push({ kind: 'text', x: x, y: y0 + i * TEXT_STEP_MM,
                       value: String(v), layer: layer, color: null, lw: null });
            i++;
        }
        return out;
    }

    // замена плейсхолдеров { kind: 'sample', name } на геометрию блока name
    // (рекурсивно: блоки могут сами содержать директивы sample:)
    function resolveSamples(list, blocks, variants, attrs, attrDefs, env, depth) {
        if (depth > 32) return list;    // защита от циклических ссылок
        const out = [];
        for (const s of list) {
            if (s && s.kind === 'sample') {
                const geom = blocks[s.name] || [];
                const vinfo = variants[s.name];
                const vname = s.variant || (vinfo ? vinfo.default : null);
                const vshapes = (vname && vinfo && vinfo.shapes[vname]) ? vinfo.shapes[vname] : [];
                if (s.variant && !(vinfo && vinfo.shapes[s.variant]))
                    console.warn('ved: вариант не найден: ' + s.name + '/' + s.variant);
                let resolved = [];
                if (geom.length || vshapes.length)
                    resolved = resolveSamples(geom.concat(vshapes), blocks, variants, attrs, attrDefs, env, depth + 1);
                else console.warn('ved: образец не найден: ' + s.name);
                // видимые атрибуты блока (refdes, value, ...) — над bbox
                // геометрии с отступом не менее ATTR_MARGIN_MM (1 мм)
                const box = shapesBBox(resolved);
                resolved = resolved.concat(attrTextShapes(s.name, attrs, attrDefs, env, box));
                if (s.x || s.y) resolved = resolved.map((sh) => translateShape(sh, s.x || 0, s.y || 0));
                out.push.apply(out, resolved);
            } else {
                out.push(s);
            }
        }
        return out;
    }

    // разбор документа с кросс-файловыми ссылками: сначала библиотека
    // (общие слои/блоки из других .ved-файлов), затем сам документ
    // (его определения перекрывают библиотечные).
    // Библиотека разбирается дважды: 1-й проход собирает определения (env:
    // слои и т.п.), 2-й — строит геометрию блоков уже с полным env
    // (иначе ссылки на слои из других библиотечных файлов не разрешатся).
    function parseVed(src) {
        const env = {};
        const blocks = {};
        const units = {};    // блок -> единица по умолчанию (default_unit)
        const variants = {}; // блок -> варианты графики (variant { ... })
        const attrs = {};    // блок -> значения атрибутов (key = value)
        const attrDefs = {}; // имя атрибута -> { visible, layer }
        for (const libSrc of LIB) parseSource(libSrc, env, blocks, true, units, variants, attrs, attrDefs);
        for (const libSrc of LIB) parseSource(libSrc, env, blocks, true, units, variants, attrs, attrDefs);
        return parseSource(src, env, blocks, false, units, variants, attrs, attrDefs);
    }

    // стиль фигуры: цвет и толщина с учётом слоя
    function styleFor(s) {
        let color = (s.color && s.color.kind === 'color') ? s.color : null;
        let lw = s.lw;
        let font = (s.size != null) ? s.size : FONT_MM; // кегль текста (мм)
        if (s.layer && s.layer.kind === 'layer') {
            if (!color && s.layer.color && s.layer.color.kind === 'color') color = s.layer.color;
            if (lw == null && s.layer.lw != null) lw = s.layer.lw;
            if (s.layer.font != null) font = s.layer.font; // font: слоя -> кегль текста
        }
        const stroke = color ? 'rgba(' + color.r + ',' + color.g + ',' + color.b + ',' + color.a + ')'
                             : 'var(--vscode-editor-foreground)';
        const width = (lw != null) ? lw : (3 / MM_PX); // по умолчанию 3px
        return { stroke: stroke, width: width, font: font };
    }

    // опорная точка поворота: начало линии / первая точка полилинии /
    // центр окружности / сама точка
    function anchorOf(s) {
        if (s.kind === 'line') return s.from;
        if (s.kind === 'pline') return s.points[0] || { x: 0, y: 0 };
        if (s.kind === 'arc') return s.from;
        if (s.kind === 'circle') return s.center;
        return { x: s.x, y: s.y };
    }

    function renderVed(shapes) {
        while (drawing.firstChild) drawing.removeChild(drawing.firstChild);
        for (const s of shapes) {
            if (s.kind === 'layer') continue;
            const st = styleFor(s);
            let el = null;
            if (s.kind === 'line') {
                el = document.createElementNS(NS, 'line');
                el.setAttribute('x1', s.from.x); el.setAttribute('y1', s.from.y);
                el.setAttribute('x2', s.to.x);   el.setAttribute('y2', s.to.y);
                el.setAttribute('fill', 'none');
                el.setAttribute('stroke', st.stroke);
                // закруглённые концы линий
                el.setAttribute('stroke-linecap', 'round');
                el.setAttribute('stroke-linejoin', 'round');
            } else if (s.kind === 'pline') {
                el = document.createElementNS(NS, 'polyline');
                el.setAttribute('points', s.points.map((p) => p.x + ',' + p.y).join(' '));
                el.setAttribute('fill', 'none');
                el.setAttribute('stroke', st.stroke);
                el.setAttribute('stroke-linecap', 'round');
                el.setAttribute('stroke-linejoin', 'round');
            } else if (s.kind === 'arc') {
                // дуга отрисовывается полилинией из сэмплированных точек —
                // устойчиво к отражению группы #drawing по Y
                el = document.createElementNS(NS, 'polyline');
                el.setAttribute('points', s.points.map((p) => p.x + ',' + p.y).join(' '));
                el.setAttribute('fill', 'none');
                el.setAttribute('stroke', st.stroke);
                el.setAttribute('stroke-linecap', 'round');
                el.setAttribute('stroke-linejoin', 'round');
            } else if (s.kind === 'rect') {
                el = document.createElementNS(NS, 'rect');
                el.setAttribute('x', s.x); el.setAttribute('y', s.y);
                el.setAttribute('width', s.w); el.setAttribute('height', s.h);
                el.setAttribute('fill', 'none');
                el.setAttribute('stroke', st.stroke);
                // закруглённые углы прямоугольника
                el.setAttribute('stroke-linecap', 'round');
                el.setAttribute('stroke-linejoin', 'round');
            } else if (s.kind === 'circle') {
                el = document.createElementNS(NS, 'circle');
                el.setAttribute('cx', s.center.x); el.setAttribute('cy', s.center.y);
                el.setAttribute('r', s.radius);
                el.setAttribute('fill', 'none');
                el.setAttribute('stroke', st.stroke);
            } else if (s.kind === 'point') {
                el = document.createElementNS(NS, 'circle');
                el.setAttribute('cx', s.x); el.setAttribute('cy', s.y);
                el.setAttribute('r', Math.max(st.width / 2, 0.2));
                el.setAttribute('stroke', 'none');
                el.setAttribute('fill', st.stroke);
            } else if (s.kind === 'text') {
                // текст атрибута: группа #drawing отражена по Y, поэтому
                // компенсируем масштабом — иначе надпись будет зеркальной
                el = document.createElementNS(NS, 'text');
                el.setAttribute('transform',
                    'translate(' + s.x + ',' + s.y + ') scale(1,-1)');
                el.setAttribute('fill', st.stroke);
                el.setAttribute('stroke', 'none');
                // кегль ГОСТ (высота прописных, мм) -> em SVG font-size
                el.setAttribute('font-size', st.font * FONT_EM);
                // шрифт ГОСТ из поставки расширения (offline); наклонное
                // начертание — ГОСТ-стиль (font-style: italic -> slanted)
                el.setAttribute('font-family', FAMILY);
                if (fontStyle === 'slanted') el.setAttribute('font-style', 'italic');
                el.setAttribute('text-anchor', 'middle');
                el.textContent = s.value;
            }
            if (el) {
                el.setAttribute('stroke-width', st.width);
                if (s.rot) {   // поворот вокруг опорной точки фигуры
                    const o = anchorOf(s);
                    // соглашение углов: положительный — по часовой стрелке (CW),
                    // отрицательный — против (CCW). Группа #drawing отражена по Y,
                    // поэтому для CW-положительного направления знак угла SVG
                    // инвертируется (-s.rot)
                    el.setAttribute('transform',
                        'rotate(' + (-s.rot) + ' ' + o.x + ' ' + o.y + ')');
                }
                drawing.appendChild(el);
            }
        }
    }

    // вписать все фигуры в окно
    function fit(shapes) {
        let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
        for (const s of shapes) {
            let pts = [];
            if (s.kind === 'line') pts = [s.from, s.to];
            else if (s.kind === 'pline') pts = s.points;
            else if (s.kind === 'arc') pts = s.points;
            else if (s.kind === 'rect') pts = [{ x: s.x, y: s.y }, { x: s.x + s.w, y: s.y + s.h }];
            else if (s.kind === 'circle') pts = [{ x: s.center.x - s.radius, y: s.center.y - s.radius },
                                                 { x: s.center.x + s.radius, y: s.center.y + s.radius }];
            else if (s.kind === 'point') pts = [s];
            else if (s.kind === 'text') pts = [{ x: s.x, y: s.y }];
            for (const p of pts) {
                minx = Math.min(minx, p.x); miny = Math.min(miny, p.y);
                maxx = Math.max(maxx, p.x); maxy = Math.max(maxy, p.y);
            }
        }
        const r = svg.getBoundingClientRect();
        if (!isFinite(minx) || !r.width || !r.height) { apply(); return; }
        const pad = 5;
        minx -= pad; miny -= pad; maxx += pad; maxy += pad;
        const sx = r.width / (maxx - minx), sy = r.height / (maxy - miny);
        scale = clamp(Math.min(sx, sy), MIN, MAX);
        const vw = r.width / scale, vh = r.height / scale;
        // ось +Y направлена вверх: #drawing отражена по Y, поэтому bbox в
        // координатах отрисовки = [minx..maxx] × [-maxy..-miny]
        vx = (minx + maxx) / 2 - vw / 2;
        vy = -(miny + maxy) / 2 - vh / 2;
        apply();
    }

    let shapes = parseVed(SRC);
    renderVed(shapes);
    if (savedState.scale == null) {
        fit(shapes);   // первичный показ: вписать всё в окно
    } else {
        scale = savedState.scale; vx = savedState.vx; vy = savedState.vy;
        apply();
    }

    // обновление содержимого/конфигурации без перезагрузки страницы:
    // сохраняются и фокус, и текущий вид (зум/сдвиг)
    window.addEventListener('message', function (ev) {
        const msg = ev.data || {};
        if (msg.type === 'ved.update') {
            SRC = msg.text;
            // библиотека пересылается только при изменении графа зависимостей
            // (sync.js): документ и затронутые им .ved перерисовываются
            // с актуальными определениями слоёв/блоков
            if (msg.library) LIB = msg.library;
            shapes = parseVed(SRC);
            renderVed(shapes);
        } else if (msg.type === 'ved.config') {
            const restyle = (msg.fontStyle && msg.fontStyle !== fontStyle);
            mode = msg.mode;
            if (msg.fontStyle) fontStyle = msg.fontStyle;
            // смена начертания текста требует перерисовки фигур (font-style
            // задаётся на элементе); смена режима сетки — только apply()
            if (restyle) renderVed(shapes); else apply();
        }
    });
})();
</script>
</body>
</html>`;
}

module.exports = { renderHtml };
