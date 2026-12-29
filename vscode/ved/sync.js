// граф зависимостей между .ved-файлами: разбор ссылок (sample:, layer:,
// базовые типы блоков, inherit:) и определений (блоки, переменные-слои),
// отслеживание изменений файлов и связей между ними с перерисовкой
// затронутых окон рендера актуальными данными
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

const fs = require('fs');
const path = require('path');

/**
 * Убрать комментарии: '//' до конца строки и блочные '/* ... *\/'.
 * '#' не комментарий — он зарезервирован под цвет #RGB/#RGBA.
 * @param {string} src исходный текст
 * @returns {string} текст без комментариев
 */
function stripComments(src) {
    const out = [];
    let inBlock = false;
    for (let ln of String(src).split(/\r?\n/)) {
        if (inBlock) {
            const e = ln.indexOf('*/');
            if (e < 0) continue;            // строка целиком внутри комментария
            ln = ln.slice(e + 2);
            inBlock = false;
        }
        ln = ln.replace(/\/\/[^\n]*/g, '');
        const b = ln.indexOf('/*');
        if (b >= 0) {
            const e = ln.indexOf('*/', b + 2);
            if (e < 0) { inBlock = true; ln = ln.slice(0, b); }
            else ln = ln.slice(0, b) + ln.slice(e + 2);
        }
        out.push(ln);
    }
    return out.join('\n');
}

/**
 * Разбор одного исходника .ved: множества определений (defs) и ссылок (refs)
 * на символы. Символы — имена блоков, переменные (в т.ч. слои) и типы.
 *
 * - определения: имена блоков (`name` либо `name : type {`) и присваивания
 *   (`name = ...`, включая переменные-слои `draw = layer ...`);
 * - ссылки: `sample: <name>`, `layer: <name>` (голый идентификатор, не строка),
 *   базовый тип блока (`name : type {`, в т.ч. составной `block.attr`),
 *   цели директив `inherit:`/`inher:`.
 *
 * @param {string} text исходный текст документа
 * @returns {{defs: Set<string>, refs: Set<string>}}
 */
function analyze(text) {
    const defs = new Set();
    const refs = new Set();
    const src = stripComments(text);
    for (let ln of src.split('\n')) {
        ln = ln.trim();
        if (!ln) continue;
        // открытие блока: "name" либо "name : type" (type может быть "base.sub")
        const bm = /^([A-Za-z_]\w*)\s*(?::\s*([A-Za-z_]\w*(?:\.\w+)*))?\s*\{\s*$/.exec(ln);
        if (bm) {
            defs.add(bm[1]);
            if (bm[2]) refs.add(bm[2].split('.')[0]);   // базовый тип блока
            continue;
        }
        // директива "sample: <name>" — отрисовать образец блока <name>
        const sm = /^sample\s*:\s*([A-Za-z_]\w*)\s*$/.exec(ln);
        if (sm) { refs.add(sm[1]); continue; }
        // наследование "inherit: a,b" / "inher: a"
        const im = /^(?:inherit|inher)\s*:\s*([\s\S]+)$/.exec(ln);
        if (im) {
            for (const t of im[1].split(/[\s,]+/)) {
                if (/^[A-Za-z_]\w*$/.test(t)) refs.add(t);
            }
            continue;
        }
        // присваивание "name = <expr>" (в т.ч. переменная-слой)
        const am = /^([A-Za-z_]\w*)\s*=\s*([\s\S]+)$/.exec(ln);
        if (am) defs.add(am[1]);
        // ссылки на слои: "layer: <ident>" (значение-строка ссылкой не является)
        const re = /\blayer\s*:\s*([A-Za-z_]\w*)/g;
        let m;
        while ((m = re.exec(ln))) refs.add(m[1]);
    }
    return { defs: defs, refs: refs };
}

/**
 * Граф зависимостей между .ved-файлами.
 *
 * Узел — файл (по абсолютному пути). Ребро A → B означает, что файл A
 * ссылается на символ, определённый в файле B (кросс-файловая ссылка).
 * Граф перестраивается лениво (build) после любого изменения файла или
 * его связей (ссылок), поэтому изменения связей учитываются автоматически.
 */
class VedGraph {
    constructor() {
        /** @type {Map<string, {text:string, defs:Set<string>, refs:Set<string>, edges:Set<string>}>} */
        this.files = new Map();
        this.dirty = true;
        /** @type {Map<string, Set<string>>} символ -> файлы, его определяющие */
        this.index = new Map();
    }

    has(fsPath) { return this.files.has(fsPath); }
    get(fsPath) { return this.files.get(fsPath); }

    /** добавить/обновить файл: переразобрать определения и ссылки */
    set(fsPath, text) {
        const a = analyze(text);
        a.text = text;
        a.edges = new Set();
        this.files.set(fsPath, a);
        this.dirty = true;
    }

    /** удалить файл из графа */
    remove(fsPath) {
        if (this.files.delete(fsPath)) this.dirty = true;
    }

    /** построить индекс определений и рёбра (лениво, после изменений) */
    build() {
        if (!this.dirty) return;
        const index = new Map();
        for (const [p, a] of this.files) {
            for (const d of a.defs) {
                if (!index.has(d)) index.set(d, new Set());
                index.get(d).add(p);
            }
        }
        for (const [p, a] of this.files) {
            const edges = new Set();
            for (const r of a.refs) {
                const defs = index.get(r);
                if (!defs) continue;
                for (const q of defs) if (q !== p) edges.add(q);
            }
            a.edges = edges;
        }
        this.index = index;
        this.dirty = false;
    }

    /**
     * Файлы, (транзитивно) зависящие от fsPath, включая сам fsPath.
     * Именно эти рендеры затронуты изменением файла или его связей.
     * @returns {Set<string>}
     */
    affected(fsPath) {
        this.build();
        const rev = new Map();   // обратные рёбра: B -> {A : A зависит от B}
        for (const [p, a] of this.files) {
            for (const q of a.edges) {
                if (!rev.has(q)) rev.set(q, new Set());
                rev.get(q).add(p);
            }
        }
        const seen = new Set([fsPath]);
        const stack = [fsPath];
        while (stack.length) {
            const c = stack.pop();
            const deps = rev.get(c);
            if (!deps) continue;
            for (const d of deps) if (!seen.has(d)) { seen.add(d); stack.push(d); }
        }
        return seen;
    }

    /**
     * Файлы, от которых (транзитивно) зависит fsPath, без самого fsPath —
     * замыкание зависимостей (библиотека, нужная для рендера документа).
     * @returns {Set<string>}
     */
    closure(fsPath) {
        this.build();
        const seen = new Set();
        const a = this.files.get(fsPath);
        if (!a) return seen;
        const stack = [].concat([...a.edges]);
        while (stack.length) {
            const c = stack.pop();
            if (seen.has(c)) continue;
            seen.add(c);
            const b = this.files.get(c);
            if (b) for (const e of b.edges) if (!seen.has(e)) stack.push(e);
        }
        return seen;
    }
}

/**
 * Синхронизация .ved-файлов по графу зависимостей: поиск библиотеки
 * (кросс-файловые ссылки) для документа и определение файлов, затронутых
 * изменением. Панелями рендера и подписками управляет split.js.
 */
class VedSync {
    constructor() {
        this.graph = new VedGraph();
    }

    /** зарегистрировать/обновить содержимое файла (из редактора или с диска) */
    setFile(fsPath, text) { this.graph.set(fsPath, text); }

    /** убрать файл из графа (документ закрыт) */
    removeFile(fsPath) { this.graph.remove(fsPath); }

    /** файлы, затронутые изменением fsPath (включая сам fsPath) */
    affected(fsPath) { return this.graph.affected(fsPath); }

    /** рекурсивно найти все .ved-файлы в каталоге */
    scanVed(dir) {
        const out = [];
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
        catch (e) { return out; }
        for (const e of entries) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) out.push.apply(out, this.scanVed(p));
            else if (e.isFile() && e.name.endsWith('.ved')) out.push(p);
        }
        return out;
    }

    /** корень .ved-библиотеки: ближайший предок документа с подкаталогом ved/lib */
    libraryRoot(fsPath) {
        let dir = path.dirname(fsPath);
        while (true) {
            const lib = path.join(dir, 'ved', 'lib');
            if (fs.existsSync(lib)) return lib;
            const up = path.dirname(dir);
            if (up === dir) return null;
            dir = up;
        }
    }

    /**
     * Исходники .ved-библиотеки для кросс-файловых ссылок документа — только
     * файлы замыкания зависимостей (то, что документ реально использует),
     * найденные от документа вверх по дереву. Файлы, ещё не попавшие в граф,
     * читаются с диска; открытые в редакторе берутся в актуальном виде.
     * @returns {string[]} тексты файлов библиотеки
     */
    library(fsPath) {
        const root = this.libraryRoot(fsPath);
        if (!root) return [];
        for (const f of this.scanVed(root)) {
            if (this.graph.has(f)) continue;
            try { this.graph.set(f, fs.readFileSync(f, 'utf8')); } catch (e) { /* пропускаем */ }
        }
        const texts = [];
        const files = [...this.graph.closure(fsPath)].filter((f) => under(root, f)).sort();
        for (const f of files) {
            const a = this.graph.get(f);
            if (a) texts.push(a.text);
        }
        return texts;
    }
}

/**
 * Лежит ли файл f внутри каталога root (без учёта самого root).
 * @returns {boolean}
 */
function under(root, f) {
    const rel = path.relative(root, f);
    return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

module.exports = { VedSync, VedGraph, analyze };
