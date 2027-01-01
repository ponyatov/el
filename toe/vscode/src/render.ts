import * as vscode from 'vscode';
import {
  isSupportedLanguage,
  schWires,
  SCH_LANGUAGE,
} from './extension';

/** Идентификатор webview-view «Схема» (см. contributes.views в package.json). */
const SCHEMATIC_VIEW_ID = 'toe.schematicView';
/**
 * Ключ контекста видимости док-панели «Схема» (см. `when` для view
 * `toe.schematicView` в package.json). Панель показывается только для файлов,
 * поддерживаемых расширением (.sch/.sym/.cir), и автоматически скрывается
 * (сворачивается) для всех остальных файлов.
 */
const SCHEMATIC_VIEW_CONTEXT = 'toe.schematicViewVisible';

/**
 * Провайдер док-панели «Схема»: webview-view с векторным рендером проводников
 * (секция <Wires>) активной .sch-схемы. HTML-каркас содержит CSP и корневой
 * контейнер `<svg>`, в который отрисовываются проводники.
 *
 * Заголовок панели показывает имя файла активного редактора (вместо
 * статического «TOE: Схема») и обновляется при смене активного редактора.
 */
class SchematicViewProvider implements vscode.WebviewViewProvider {
  /** Ссылка на созданный webview-view для обновления заголовка и рендера. */
  private view: vscode.WebviewView | undefined;

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = schematicViewHtml(webviewView.webview);
    this.updateTitle();
    // скрипт webview присылает 'ready' после загрузки — тогда отдаём данные
    webviewView.webview.onDidReceiveMessage((message) => {
      if (message?.type === 'ready') {
        this.render();
      }
    });
    webviewView.onDidDispose(() => {
      this.view = undefined;
    });
  }

  /**
   * Обновляет заголовок панели именем файла активного редактора. Если
   * активного редактора нет, возвращает исходное имя «Схема».
   */
  updateTitle(): void {
    if (!this.view) {
      return;
    }
    const editor = vscode.window.activeTextEditor;
    const fileName = editor
      ? editor.document.fileName.split(/[\\/]/).pop()
      : undefined;
    this.view.title = fileName || 'Схема';
  }

  /**
   * Отправляет в webview проводники (секцию <Wires>) активной .sch-схемы.
   * Если активный документ не является схемой, отправляется пустой список —
   * панель очищается.
   */
  render(): void {
    if (!this.view) {
      return;
    }
    const document = vscode.window.activeTextEditor?.document;
    const wires =
      document && document.languageId === SCH_LANGUAGE
        ? schWires(document)
        : [];
    void this.view.webview.postMessage({ type: 'wires', wires });
  }
}

/**
 * Регистрирует док-панель «Схема» (id `toe.schematicView`) в нижнем
 * контейнере панелей VS Code. Панель отрисовывает проводники (секцию
 * <Wires>) активной .sch-схемы и обновляется при смене активного редактора и
 * при изменении текста схемы. Заголовок панели следует за именем файла
 * активного редактора.
 *
 * Панель показывается только для файлов, поддерживаемых расширением
 * (.sch/.sym/.cir), и автоматически скрывается (сворачивается) при переходе к
 * любому другому файлу — через контекст `toe.schematicViewVisible` и
 * `when`-условие view в package.json.
 */
export function setupSchematicView(context: vscode.ExtensionContext): void {
  const provider = new SchematicViewProvider();

  // обновить видимость панели по языку активного документа
  const updateVisibility = (): void => {
    const languageId = vscode.window.activeTextEditor?.document.languageId;
    void vscode.commands.executeCommand(
      'setContext',
      SCHEMATIC_VIEW_CONTEXT,
      isSupportedLanguage(languageId)
    );
  };

  updateVisibility();

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SCHEMATIC_VIEW_ID, provider),
    vscode.window.onDidChangeActiveTextEditor(() => {
      provider.updateTitle();
      updateVisibility();
      provider.render();
    }),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document === vscode.window.activeTextEditor?.document) {
        provider.render();
      }
    })
  );
}

/**
 * Возвращает HTML-каркас док-панели «Схема».
 *
 * Каркас содержит:
 *  - точечную сетку с шагом 100 mil (см. `GRID_MIL` в скрипте webview);
 *  - векторный рендер проводников (секция <Wires>) активной .sch-схемы,
 *    координаты которых приходят из расширения сообщением `wires`;
 *  - автоматическую подгонку видимой области под габариты схемы;
 *  - изменение масштаба скроллером мыши (зум относительно курсора);
 *  - сброс масштаба к `zoom = 1.0` нажатием средней кнопки мыши.
 *
 * Единицы координат схемы Qucs (см. `.codeassistant/skills/el/qucs/sch.m`):
 * `coord:unit.geometric = mil/10` — 1 единица координат = 10 mil, поэтому
 * 1 единица координат = `COORD` CSS px при `zoom = 1.0` (1 mil = 0.096 CSS px).
 */
function schematicViewHtml(webview: vscode.Webview): string {
  const nonce = makeNonce();
  const csp = [
    "default-src 'none'",
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}'`,
  ].join('; ');
  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Схема</title>
  <style>
    html, body { margin: 0; padding: 0; }
    #schematic { display: block; width: 100%; height: 100vh; cursor: default; }
  </style>
</head>
<body>
  <svg id="schematic" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <pattern id="dotGrid" patternUnits="userSpaceOnUse">
        <circle cx="0" cy="0" r="0.5" fill="#9aa0a6"></circle>
      </pattern>
    </defs>
    <g id="viewport">
      <rect id="grid" fill="url(#dotGrid)"></rect>
      <g id="content"></g>
    </g>
  </svg>
  <script nonce="${nonce}">
(function () {
  'use strict';

  var vscode = acquireVsCodeApi();

  // 1 CSS px = 1/96 дюйма, 1 mil = 1/1000 дюйма => 1 mil = 0.096 CSS px
  var MIL = 96 / 1000;
  // coord:unit.geometric = mil/10 => 1 единица координат схемы = 10 mil
  var COORD_MIL = 10;
  var COORD = COORD_MIL * MIL;        // единица координат схемы в CSS px при zoom = 1
  var GRID_MIL = 100;                 // шаг точечной сетки, mil
  var GRID = GRID_MIL * MIL;          // шаг сетки в CSS px при zoom = 1
  var MIN_ZOOM = 0.1;
  var MAX_ZOOM = 40;

  var SVGNS = 'http://www.w3.org/2000/svg';
  var WIRE_COLOR = '#008080';
  // толщина проводника по умолчанию, единицы координат схемы (mil/10)
  var WIRE_WIDTH = 2;
  var WIRE_LABEL_COLOR = '#808080';
  var WIRE_LABEL_SIZE = 10;           // размер метки проводника, CSS px
  // отладочная отрисовка метки: красное подчёркивание, точка привязки на
  // проводнике и соединительная линия (всё красное, толщина 1 CSS px)
  var LABEL_ANCHOR_COLOR = '#ff0000';  // цвет подчёркивания/точки/линии привязки
  var LABEL_UNDERLINE_WIDTH = 1;       // толщина подчёркивания, CSS px
  var LABEL_UNDERLINE_GAP = 2;         // зазор текст-подчёркивание, CSS px
  var LABEL_ANCHOR_RADIUS = 2;         // радиус красной точки привязки, CSS px

  var svg = document.getElementById('schematic');
  var viewport = document.getElementById('viewport');
  var grid = document.getElementById('grid');
  var content = document.getElementById('content');
  var pattern = document.getElementById('dotGrid');

  var zoom = 1;
  var panX = 0;
  var panY = 0;

  // шаг точечной сетки: 100 mil
  pattern.setAttribute('width', String(GRID));
  pattern.setAttribute('height', String(GRID));

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  // растянуть прямоугольник сетки на всю видимую область (в координатах схемы)
  function resizeGrid() {
    var box = svg.getBoundingClientRect();
    var w = box.width || svg.clientWidth;
    var h = box.height || svg.clientHeight;
    var x0 = -panX / zoom;
    var y0 = -panY / zoom;
    var x1 = (w - panX) / zoom;
    var y1 = (h - panY) / zoom;
    grid.setAttribute('x', String(x0));
    grid.setAttribute('y', String(y0));
    grid.setAttribute('width', String(x1 - x0));
    grid.setAttribute('height', String(y1 - y0));
  }

  function apply() {
    viewport.setAttribute('transform',
      'translate(' + panX + ' ' + panY + ') scale(' + zoom + ')');
    resizeGrid();
  }

  // подобрать масштаб и смещение так, чтобы габариты схемы были видны целиком
  function fitView(minX, minY, maxX, maxY) {
    var box = svg.getBoundingClientRect();
    var w = box.width || svg.clientWidth || 800;
    var h = box.height || svg.clientHeight || 600;
    var pad = 24;
    var cw = Math.max(maxX - minX, 1);
    var ch = Math.max(maxY - minY, 1);
    zoom = clamp(
      Math.min((w - 2 * pad) / cw, (h - 2 * pad) / ch),
      MIN_ZOOM,
      MAX_ZOOM
    );
    panX = (w - cw * zoom) / 2 - minX * zoom;
    panY = (h - ch * zoom) / 2 - minY * zoom;
  }

  // отрисовать проводники секции <Wires> и подогнать вид под их габариты
  function setWires(wires) {
    content.textContent = '';
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function extend(x, y) {
      if (x < minX) { minX = x; }
      if (y < minY) { minY = y; }
      if (x > maxX) { maxX = x; }
      if (y > maxY) { maxY = y; }
    }
    for (var i = 0; i < wires.length; i++) {
      var wire = wires[i];
      var x1 = wire.x1 * COORD, y1 = wire.y1 * COORD;
      var x2 = wire.x2 * COORD, y2 = wire.y2 * COORD;

      // толщина проводника в единицах координат схемы (line_width из .sch или
      // значение по умолчанию) -> в CSS px при zoom = 1; масштабируется вместе
      // с зумом, как и геометрия проводника (как в Qucs)
      var width =
        (wire.lineWidth && wire.lineWidth > 0 ? wire.lineWidth : WIRE_WIDTH) *
        COORD;

      var line = document.createElementNS(SVGNS, 'line');
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      line.setAttribute('stroke', wire.color || WIRE_COLOR);
      line.setAttribute('stroke-width', String(width));
      line.setAttribute('stroke-linecap', 'round');
      content.appendChild(line);
      extend(x1, y1);
      extend(x2, y2);

      if (wire.label) {
        // метка цепи рисуется в своих координатах (labelx,labely) из .sch —
        // это координаты листа (единицы схемы), поэтому применяются напрямую;
        // если они не заданы — по середине провода
        var lx = (wire.labelX !== undefined)
          ? wire.labelX * COORD
          : (x1 + x2) / 2;
        var ly = (wire.labelY !== undefined)
          ? wire.labelY * COORD
          : (y1 + y2) / 2 - WIRE_LABEL_SIZE / 3;

        // текст метки: (labelx,labely) задают ВЕРХНЮЮ границу текста, а его
        // высота отсчитывается вниз (в сторону +Y, экранная СК). В SVG же
        // атрибут y — это базовая линия (baseline), поэтому прижимаем текст к
        // ly сверху через dominant-baseline: hanging.
        var label = document.createElementNS(SVGNS, 'text');
        label.setAttribute('x', String(lx));
        label.setAttribute('y', String(ly));
        label.setAttribute('dominant-baseline', 'hanging');
        label.setAttribute('fill', WIRE_LABEL_COLOR);
        label.setAttribute('font-size', String(WIRE_LABEL_SIZE));
        label.setAttribute('vector-effect', 'non-scaling-stroke');
        label.textContent = wire.label;
        content.appendChild(label);

        // габариты текста метки: измеряем; при недоступности — оценка.
        // высота отсчитывается вниз от ly (в сторону +Y).
        var labelWidth = 0;
        var labelHeight = WIRE_LABEL_SIZE;
        try {
          var bbox = label.getBBox();
          labelWidth = bbox.width;
          if (bbox.height > 0) {
            labelHeight = bbox.height;
          }
        } catch (err) {
          labelWidth = 0;
        }
        if (!(labelWidth > 0)) {
          labelWidth = wire.label.length * WIRE_LABEL_SIZE * 0.6;
        }

        // подчёркивание метки: красная линия 1px под текстом, ниже его высоты
        var uy = ly + labelHeight + LABEL_UNDERLINE_GAP;
        var ux1 = lx;
        var ux2 = lx + labelWidth;
        var underline = document.createElementNS(SVGNS, 'line');
        underline.setAttribute('x1', String(ux1));
        underline.setAttribute('y1', String(uy));
        underline.setAttribute('x2', String(ux2));
        underline.setAttribute('y2', String(uy));
        underline.setAttribute('stroke', LABEL_ANCHOR_COLOR);
        underline.setAttribute('stroke-width', String(LABEL_UNDERLINE_WIDTH));
        underline.setAttribute('vector-effect', 'non-scaling-stroke');
        content.appendChild(underline);

        // точка привязки метки: начало линии проводника (x1, y1)
        var ax = x1, ay = y1;

        // соединительная линия: от точки привязки на линии к ближайшей точке
        // подчёркивания метки
        var connect = document.createElementNS(SVGNS, 'line');
        connect.setAttribute('x1', String(ax));
        connect.setAttribute('y1', String(ay));
        connect.setAttribute('x2', String(clamp(ax, ux1, ux2)));
        connect.setAttribute('y2', String(uy));
        connect.setAttribute('stroke', LABEL_ANCHOR_COLOR);
        connect.setAttribute('stroke-width', String(LABEL_UNDERLINE_WIDTH));
        connect.setAttribute('vector-effect', 'non-scaling-stroke');
        content.appendChild(connect);

        // красная точка в точке привязки метки на линии
        var anchor = document.createElementNS(SVGNS, 'circle');
        anchor.setAttribute('cx', String(ax));
        anchor.setAttribute('cy', String(ay));
        anchor.setAttribute('r', String(LABEL_ANCHOR_RADIUS));
        anchor.setAttribute('fill', LABEL_ANCHOR_COLOR);
        anchor.setAttribute('vector-effect', 'non-scaling-stroke');
        content.appendChild(anchor);

        extend(lx, ly);
        extend(ux2, uy);
        extend(ax, ay);
      }
    }
    if (isFinite(minX)) {
      fitView(minX, minY, maxX, maxY);
    }
    apply();
  }

  // изменение масштаба скроллером мыши относительно позиции курсора
  svg.addEventListener('wheel', function (e) {
    e.preventDefault();
    var box = svg.getBoundingClientRect();
    var mx = e.clientX - box.left;
    var my = e.clientY - box.top;
    var factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    var next = clamp(zoom * factor, MIN_ZOOM, MAX_ZOOM);
    // точка под курсором остаётся неподвижной
    panX = mx - (mx - panX) * (next / zoom);
    panY = my - (my - panY) * (next / zoom);
    zoom = next;
    apply();
  }, { passive: false });

  // средняя кнопка мыши — сброс масштаба к zoom = 1.0
  svg.addEventListener('mousedown', function (e) {
    if (e.button === 1) {
      e.preventDefault();
      zoom = 1;
      panX = 0;
      panY = 0;
      apply();
    }
  });

  // подавить автоскролл браузера при отпускании средней кнопки
  svg.addEventListener('auxclick', function (e) {
    if (e.button === 1) { e.preventDefault(); }
  });

  window.addEventListener('resize', resizeGrid);

  // данные схемы приходят из расширения сообщением {type:'wires', wires:[...]}
  window.addEventListener('message', function (event) {
    var message = event.data;
    if (message && message.type === 'wires') {
      setWires(message.wires || []);
    }
  });

  apply();

  // сообщить расширению о готовности webview — запросить данные схемы
  vscode.postMessage({ type: 'ready' });
})();
  </script>
</body>
</html>`;
}

/** Генерирует случайный nonce для политики безопасности webview. */
function makeNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let nonce = '';
  for (let i = 0; i < 32; i++) {
    nonce += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return nonce;
}
