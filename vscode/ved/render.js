// окно рендера формата ved (SVG-канвас: сетка, зум, разбор и отрисовка фигур)
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

/**
 * HTML панели рендера: сетка привязки во всё окно + интерактив (зум, хоткеи).
 * @param {string} text исходный текст документа ved
 * @param {string} gridMode режим сетки по умолчанию: schematic | drawing
 * @returns {string} HTML-документ для vscode.WebviewPanel.webview.html
 */
function renderHtml(text, gridMode) {
    const mode = JSON.stringify(gridMode);
    const src = JSON.stringify(text || '').replace(/</g, '\\u003c');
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
    <g id="drawing" class="drawing"></g>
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
    let mode = ${mode};
    let scale = 4;          // пикселей на миллиметр (зум)
    let vx = -20, vy = -20; // левый верхний угол viewBox, мм
    let px = null, py = null; // последняя позиция курсора (пикселей, относительно канваса)

    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

    // шаг привязки сетки (мм) для текущего режима
    const STEP_MM = { schematic: 2.54, drawing: 1 };
    function snap(v) {
        const s = STEP_MM[mode] || 1;
        return Math.round(v / s) * s;
    }

    // глобальный перекрестье-курсор: бесконечные линии, привязанные к сетке
    function drawCrosshair() {
        if (px === null) { crosshair.classList.remove('on'); return; }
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
    // Обработчик на самом канвасе: срабатывает только когда фокус в окне рендера
    // (клик по канвасу), а не при работе в текстовом редакторе слева.
    svg.addEventListener('keydown', function (e) {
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
        svg.focus();
    });

    // ---- разбор и рендер формата ved ----
    const NS = 'http://www.w3.org/2000/svg';
    const drawing = document.getElementById('drawing');

    // единицы длины -> мм (px зависит от физического разрешения экрана)
    function toMM(v, unit) {
        switch (unit) {
            case 'px':  return v / MM_PX;
            case 'mil': return v * 0.0254;
            case 'in':  return v * 25.4;
            case 'm':   return v * 1000;
            default:    return v;
        }
    }

    // цвет #RGB / #RGBA: 2 бита на канал (R2G2B2A2)
    function parseColor(s) {
        const m = /^#([0-9a-fA-F]{3,4})$/.exec(s.trim());
        if (!m) return null;
        const h = m[1];
        const c = (ch) => Math.floor(parseInt(ch, 16) / 4) * 85; // 4bit -> 2bit -> 0..255
        const a = (h.length === 4) ? Math.floor(parseInt(h[3], 16) / 4) / 3 : 1;
        return { kind: 'color', r: c(h[0]), g: c(h[1]), b: c(h[2]), a: a };
    }

    // длина с единицей: "<number><unit>", unit = px|mil|in|m
    function parseLength(s) {
        const m = /^([0-9]+(?:\\.[0-9]+)?(?:[eE][-+]?\\d+)?)\\s*(px|mil|in|m)$/.exec(s.trim());
        if (!m) return null;
        return { kind: 'length', mm: toMM(parseFloat(m[1]), m[2]) };
    }

    function isPt(v) { return v && typeof v === 'object' && typeof v.x === 'number' && typeof v.y === 'number'; }
    function num(v) { if (typeof v !== 'number') throw new Error('ожидалось число'); return v; }
    function pt(v) { if (isPt(v)) return v; if (typeof v === 'number') return { x: v, y: v }; throw new Error('ожидалась точка'); }
    function lwMM(v) { if (v && v.kind === 'length') return v.mm; if (typeof v === 'number') return v / MM_PX; return null; }
    function addVal(a, b) { if (isPt(a) || isPt(b)) { const A = pt(a), B = pt(b); return { x: A.x + B.x, y: A.y + B.y }; } return a + b; }
    function subVal(a, b) { if (isPt(a) || isPt(b)) { const A = pt(a), B = pt(b); return { x: A.x - B.x, y: A.y - B.y }; } return a - b; }
    function mulVal(a, b) { if (isPt(a)) { const n = num(b); return { x: a.x * n, y: a.y * n }; } if (isPt(b)) { const n = num(a); return { x: b.x * n, y: b.y * n }; } return a * b; }
    function divVal(a, b) { if (isPt(a)) { const n = num(b); return { x: a.x / n, y: a.y / n }; } return a / b; }

    function tokenize(s) {
        return s.match(/#[0-9a-fA-F]{3,4}(?![0-9a-fA-F])|"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\\d+(?:\\.\\d+)?(?:[eE][-+]?\\d+)?|[A-Za-z_]\\w*|@|[+\\-*/()]/g) || [];
    }

    // вычислить выражение: числа, точки x@y, + - * /, pi/e, переменные
    function evaluate(tokens, env) {
        let i = 0;
        const peek = () => tokens[i];
        const next = () => tokens[i++];
        function expect(tok) { const t = next(); if (t !== tok) throw new Error('ожидалось "' + tok + '"'); }
        function primary() {
            const t = next();
            if (t === undefined) throw new Error('неожиданный конец выражения');
            if (t === '(') { const v = expr(); expect(')'); return v; }
            if (t === '-') { const v = primary(); if (typeof v !== 'number') throw new Error('унарный минус только для чисел'); return -v; }
            if (t === '+') return primary();
            if (t[0] === '#') { const c = parseColor(t); if (c) return c; throw new Error('неверный цвет: ' + t); }
            if (t[0] === '"' || t[0] === "'") return t.slice(1, -1);
            if (/^\\d/.test(t)) return parseFloat(t);
            if (t === 'pi') return Math.PI;
            if (t === 'e') return Math.E;
            if (t in env) return env[t];
            throw new Error('неизвестный идентификатор: ' + t);
        }
        function point() {
            let a = primary();
            while (peek() === '@') { next(); a = { x: num(a), y: num(primary()) }; }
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

    // значение аргумента: цвет, длина, либо выражение
    function evalValue(s, env) {
        const str = String(s).trim();
        const c = parseColor(str); if (c) return c;
        const l = parseLength(str); if (l) return l;
        return evaluate(tokenize(str), env);
    }

    // аргументы: "name: value" (struct) и/или позиционные через запятую (tuple).
    // Позиционная часть — всё до первого "name:" (например "line p1, p2 color: #f00").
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
        const positional = leading.split(',').map((x) => x.trim()).filter((x) => x.length);
        return { named: named, positional: positional };
    }

    const SHAPE_TYPES = { point: 1, line: 1, circle: 1, layer: 1 };

    function buildShape(type, args, env) {
        const a = {};
        for (const k in args.named) a[k] = evalValue(args.named[k], env);
        const p = args.positional.map((x) => evalValue(x, env));
        let shape;
        switch (type) {
            case 'point':
                shape = p.length ? { kind: 'point', x: num(p[0]), y: num(p[1]) }
                                 : { kind: 'point', x: num(a.x), y: num(a.y) };
                break;
            case 'line':
                shape = p.length ? { kind: 'line', from: pt(p[0]), to: pt(p[1]) }
                                 : { kind: 'line', from: pt(a.from), to: pt(a.to) };
                break;
            case 'circle':
                shape = p.length ? { kind: 'circle', center: pt(p[0]), radius: num(p[1]) }
                                 : { kind: 'circle', center: pt(a.center || a.at), radius: num(a.radius) };
                break;
            case 'layer':
                return { kind: 'layer', name: a.name, color: a.color || null, lw: lwMM(a.lw) };
            default:
                throw new Error('неизвестный тип: ' + type);
        }
        // необязательные атрибуты shape { color, lw, layer, rot }
        if (a.color) shape.color = a.color;
        if (a.lw != null) shape.lw = lwMM(a.lw);
        if (a.layer) shape.layer = (typeof a.layer === 'string' && env[a.layer]) ? env[a.layer] : a.layer;
        if (a.rot != null) shape.rot = num(a.rot);   // угол поворота, градусы (ccw)
        return shape;
    }

    function parseVed(src) {
        const env = {};
        const shapes = [];
        let inBlock = false;    // внутри блочного комментария /* ... */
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
                let name = null, rest = ln;
                const am = /^([A-Za-z_]\\w*)\\s*=\\s*([\\s\\S]+)$/.exec(ln);
                if (am) { name = am[1]; rest = am[2].trim(); }
                const cm = /^([A-Za-z_]\\w*)\\s*([\\s\\S]*)$/.exec(rest);
                if (cm && SHAPE_TYPES[cm[1]]) {
                    const value = buildShape(cm[1], parseArgs(cm[2]), env);
                    if (name) env[name] = value;
                    if (value.kind !== 'layer') shapes.push(value);
                } else {
                    const value = evalValue(rest, env);
                    if (name) env[name] = value;
                }
            } catch (err) {
                console.warn('ved: ' + ln + ' — ' + err.message);
            }
        }
        return shapes;
    }

    // стиль фигуры: цвет и толщина с учётом слоя
    function styleFor(s) {
        let color = (s.color && s.color.kind === 'color') ? s.color : null;
        let lw = s.lw;
        if (s.layer && s.layer.kind === 'layer') {
            if (!color && s.layer.color && s.layer.color.kind === 'color') color = s.layer.color;
            if (lw == null && s.layer.lw != null) lw = s.layer.lw;
        }
        const stroke = color ? 'rgba(' + color.r + ',' + color.g + ',' + color.b + ',' + color.a + ')'
                             : 'var(--vscode-editor-foreground)';
        const width = (lw != null) ? lw : (3 / MM_PX); // по умолчанию 3px
        return { stroke: stroke, width: width };
    }

    // опорная точка поворота: начало линии / центр окружности / сама точка
    function anchorOf(s) {
        if (s.kind === 'line') return s.from;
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
            }
            if (el) {
                el.setAttribute('stroke-width', st.width);
                if (s.rot) {   // поворот вокруг опорной точки фигуры
                    const o = anchorOf(s);
                    // в SVG положительный угол — по часовой (ось Y вниз),
                    // поэтому для «ccw» берём угол с обратным знаком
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
            else if (s.kind === 'circle') pts = [{ x: s.center.x - s.radius, y: s.center.y - s.radius },
                                                 { x: s.center.x + s.radius, y: s.center.y + s.radius }];
            else if (s.kind === 'point') pts = [s];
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
        vx = (minx + maxx) / 2 - vw / 2;
        vy = (miny + maxy) / 2 - vh / 2;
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
            shapes = parseVed(SRC);
            renderVed(shapes);
        } else if (msg.type === 'ved.config') {
            mode = msg.mode;
            apply();
        }
    });
})();
</script>
</body>
</html>`;
}

module.exports = { renderHtml };
