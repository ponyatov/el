import * as vscode from 'vscode';
import {
  ANTLRErrorListener,
  CharStreams,
  CommonTokenStream,
  RecognitionException,
  Recognizer,
  Token,
} from 'antlr4ts';
import { schLexer } from './sch/schLexer';
import {
  schParser,
  AttrContext,
  ComponentContext,
  EntryContext,
  GridContext,
  PropertyContext,
  PropertyItemContext,
  SymbolEntryContext,
  ViewContext,
  WireContext,
} from './sch/schParser';
import { symLexer } from './sym/symLexer';
import { symParser } from './sym/symParser';
import { cirLexer } from './cir/cirLexer';
import { cirParser } from './cir/cirParser';
import {
  cirSemanticTokens,
  LEGEND as SEMANTIC_LEGEND,
  makeSemanticTokensProvider,
  schSemanticTokens,
  symSemanticTokens,
} from './semantic';
import { setupSchematicView } from './render';

/** Идентификаторы языков из package.json (contributes.languages). */
export const SCH_LANGUAGE = 'sch';
const SYM_LANGUAGE = 'sym';
const CIR_LANGUAGE = 'cir';
/** Источник диагностик, отображаемый в панели Problems. */
const DIAGNOSTIC_SOURCE = 'toe';
/** Ключ настройки авто-закрытия неактивных вкладок редактора (секунды). */
const AUTOCLOSE_SETTING = 'toe.autoCloseTabs';
/** Таймаут авто-закрытия вкладок по умолчанию (секунды). */
const AUTOCLOSE_DEFAULT_SECONDS = 300;
/** Период фоновой проверки неактивных вкладок (мс). */
const AUTOCLOSE_POLL_MS = 30_000;

let diagnostics: vscode.DiagnosticCollection | undefined;
/** Время последнего получения фокуса документом (uri -> Date.now(), мс). */
const lastFocusTime = new Map<string, number>();
/** Таймер периодической проверки неактивных вкладок. */
let autoCloseTimer: NodeJS.Timeout | undefined;

/**
 * Вызывается при активации расширения (события `onLanguage:sch`,
 * `onLanguage:sym` и `onLanguage:cir`). Регистрирует проверку синтаксиса
 * `.sch`-, `.sym`- и `.cir`-файлов сгенерированными ANTLR4-парсерами из
 * грамматик `src/sch/schLexer.g4` + `src/sch/schParser.g4`,
 * `src/sym/sym.g4` и `src/cir/cir.g4`.
 */
export function activate(context: vscode.ExtensionContext): void {
  diagnostics = vscode.languages.createDiagnosticCollection(DIAGNOSTIC_SOURCE);
  context.subscriptions.push(diagnostics);

  const validate = (document: vscode.TextDocument): void => {
    if (diagnostics === undefined) {
      return;
    }
    if (!isSupportedLanguage(document.languageId)) {
      return;
    }
    diagnostics.set(document.uri, parseDiagnostics(document));
  };

  // проверить уже открытые .sch/.cir-документы
  vscode.workspace.textDocuments.forEach(validate);

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(validate),
    vscode.workspace.onDidChangeTextDocument((event) => validate(event.document)),
    vscode.workspace.onDidCloseTextDocument((document) =>
      diagnostics?.delete(document.uri)
    ),
    vscode.commands.registerCommand('toeHelper.checkSyntax', () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage('TOE: нет активного редактора');
        return;
      }
      validate(editor.document);
      vscode.window.showInformationMessage('TOE: синтаксис .sch проверен');
    }),
    vscode.commands.registerCommand('toeHelper.checkSymSyntax', () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage('TOE: нет активного редактора');
        return;
      }
      validate(editor.document);
      vscode.window.showInformationMessage('TOE: синтаксис .sym проверен');
    }),
    vscode.commands.registerCommand('toeHelper.checkCirSyntax', () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage('TOE: нет активного редактора');
        return;
      }
      validate(editor.document);
      vscode.window.showInformationMessage('TOE: синтаксис .cir проверен');
    }),
    vscode.commands.registerCommand('toeHelper.helloWorld', () => {
      const editor = vscode.window.activeTextEditor;
      const info = editor
        ? `Активный файл: ${vscode.workspace.asRelativePath(editor.document.uri)}`
        : 'Нет активного редактора';

      vscode.window.showInformationMessage(`Hello World из TOE Helper! ${info}`);
    })
  );

  // панель Outline: дерево символов для .sch-файлов на основе ANTLR-дерева
  // разбора (заголовок + секции) с разобранными атрибутами компонентов
  // (type, refdes, active, x, y, dx, dy, mirror, rotate и attr{value, visible})
  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider(
      { language: SCH_LANGUAGE },
      { provideDocumentSymbols: (document) => schDocumentSymbols(document) }
    )
  );

  // панель Outline: дерево символов для .sym-файлов на основе ANTLR-дерева
  // разбора (заголовок + секция <Symbol>) с разобранными атрибутами
  // элементов <.ID> и <Line>: координаты, цвет, толщина, стиль линии
  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider(
      { language: SYM_LANGUAGE },
      { provideDocumentSymbols: (document) => symDocumentSymbols(document) }
    )
  );

  // панель Outline: дерево символов для .cir-файлов
  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider(
      { language: CIR_LANGUAGE },
      { provideDocumentSymbols: (document) => cirDocumentSymbols(document) }
    )
  );

  // семантическая токенизация: подсветка строится напрямую по токенам
  // ANTLR-лексеров, синтезированных из грамматик src/sch/schLexer.g4,
  // src/sym/sym.g4 и src/cir/cir.g4. Накладывается поверх базовой
  // TextMate-грамматики (syntax/*.tmLanguage.json).
  context.subscriptions.push(
    vscode.languages.registerDocumentSemanticTokensProvider(
      { language: SCH_LANGUAGE },
      makeSemanticTokensProvider(schSemanticTokens),
      SEMANTIC_LEGEND
    ),
    vscode.languages.registerDocumentSemanticTokensProvider(
      { language: SYM_LANGUAGE },
      makeSemanticTokensProvider(symSemanticTokens),
      SEMANTIC_LEGEND
    ),
    vscode.languages.registerDocumentSemanticTokensProvider(
      { language: CIR_LANGUAGE },
      makeSemanticTokensProvider(cirSemanticTokens),
      SEMANTIC_LEGEND
    )
  );

  // док-панель «Схема»: векторный рендер проводников (секция <Wires>)
  // активной .sch-схемы (см. contributes.viewsContainers/views в package.json)
  setupSchematicView(context);

  // авто-закрытие вкладок текстового редактора, которые не получали фокус
  // дольше заданного в настройках времени (по умолчанию — 300 секунд;
  // значение 0 отключает авто-закрытие)
  setupAutoCloseTabs(context);

  // панель Testing: тесты расширения запускаются в текущем окне VS Code,
  // без скачивания и запуска отдельного Extension Host
  try {
    const { registerTestController } =
      require('./test/controller') as typeof import('./test/controller');
    registerTestController(context);
  } catch {
    // скомпилированные тесты недоступны (например, в упакованном расширении)
  }
}

/**
 * Создаёт слушатель ошибок ANTLR, преобразующий их в диагностики VS Code
 * и добавляющий их в переданный массив `problems`.
 */
function makeErrorListener(
  problems: vscode.Diagnostic[]
): ANTLRErrorListener<any> {
  return {
    syntaxError<T>(
      _recognizer: Recognizer<T, any>,
      offendingSymbol: T | undefined,
      line: number,
      charPositionInLine: number,
      msg: string,
      _e: RecognitionException | undefined
    ): void {
      const row = Math.max(line - 1, 0);
      const column = Math.max(charPositionInLine, 0);
      const text = (offendingSymbol as { text?: string } | undefined)?.text;
      const length = text && text.length > 0 ? text.length : 1;

      const diagnostic = new vscode.Diagnostic(
        new vscode.Range(row, column, row, column + length),
        msg,
        vscode.DiagnosticSeverity.Error
      );
      diagnostic.source = DIAGNOSTIC_SOURCE;
      problems.push(diagnostic);
    },
  };
}

/**
 * Разбирает текст документа грамматикой соответствующего языка и возвращает
 * найденные синтаксические ошибки в виде диагностик VS Code.
 */
function parseDiagnostics(document: vscode.TextDocument): vscode.Diagnostic[] {
  const problems: vscode.Diagnostic[] = [];
  const listener = makeErrorListener(problems);
  const text = document.getText();

  if (document.languageId === CIR_LANGUAGE) {
    const lexer = new cirLexer(CharStreams.fromString(text));
    const parser = new cirParser(new CommonTokenStream(lexer));

    lexer.removeErrorListeners();
    lexer.addErrorListener(listener);
    parser.removeErrorListeners();
    parser.addErrorListener(listener);

    parser.netlist();
    return problems;
  }

  if (document.languageId === SYM_LANGUAGE) {
    const lexer = new symLexer(CharStreams.fromString(text));
    const parser = new symParser(new CommonTokenStream(lexer));

    lexer.removeErrorListeners();
    lexer.addErrorListener(listener);
    parser.removeErrorListeners();
    parser.addErrorListener(listener);

    parser.symbol();
    return problems;
  }

  const lexer = new schLexer(CharStreams.fromString(text));
  const parser = new schParser(new CommonTokenStream(lexer));

  lexer.removeErrorListeners();
  lexer.addErrorListener(listener);
  parser.removeErrorListeners();
  parser.addErrorListener(listener);

  parser.schematic();

  return problems;
}

/** Вид символа в Outline для каждой секции .sch-файла. */
const SECTION_KINDS: Record<string, vscode.SymbolKind> = {
  Properties: vscode.SymbolKind.Namespace,
  Symbol: vscode.SymbolKind.Class,
  Components: vscode.SymbolKind.Class,
  Wires: vscode.SymbolKind.Array,
  Diagrams: vscode.SymbolKind.Object,
  Paintings: vscode.SymbolKind.Object,
};

/** Секция `.sch` с разобранным ANTLR-деревом разбора. */
function makeSection(
  name: string,
  ctx: { start: Token; stop?: Token },
  openToken: Token,
  children: vscode.DocumentSymbol[]
): vscode.DocumentSymbol {
  const section = new vscode.DocumentSymbol(
    name,
    '',
    SECTION_KINDS[name] ?? vscode.SymbolKind.Namespace,
    contextRange(ctx),
    tokenRange(openToken)
  );
  section.children.push(...children);
  return section;
}

/**
 * Строит дерево символов документа `.sch` для панели Outline на основе
 * разобранного ANTLR-дерева: корень (файл) -> секции -> элементы.
 * Для компонентов секции <Components> дополнительно разбираются и
 * показываются их атрибуты (active, x, y, dx, dy, mirror, rotate и
 * список attr{value, visible}). При ошибке разбора используется
 * резервный regex-разбор (`documentSymbols`).
 */
export function schDocumentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
  try {
    const lexer = new schLexer(CharStreams.fromString(document.getText()));
    const parser = new schParser(new CommonTokenStream(lexer));
    lexer.removeErrorListeners();
    parser.removeErrorListeners();

    const tree = parser.schematic();

    const headerToken = tree.header().HEADER().symbol;
    const version = /<Qucs Schematic ([^>]*)>/.exec(headerToken.text ?? '')?.[1] ?? '';
    const root = new vscode.DocumentSymbol(
      'Qucs Schematic',
      version,
      vscode.SymbolKind.File,
      contextRange(tree),
      tokenRange(headerToken)
    );

    for (const sectionCtx of tree.section()) {
      const propertiesCtx = sectionCtx.properties();
      if (propertiesCtx) {
        root.children.push(
          makeSection(
            'Properties',
            propertiesCtx,
            propertiesCtx.OPEN_PROPERTIES().symbol,
            propertiesCtx.propertyItem().map((p) => schPropertyItemSymbol(p))
          )
        );
        continue;
      }
      const symbolCtx = sectionCtx.symbol();
      if (symbolCtx) {
        root.children.push(
          makeSection(
            'Symbol',
            symbolCtx,
            symbolCtx.OPEN_SYMBOL().symbol,
            symbolCtx.symbolEntry().map((e) => schSymbolEntrySymbol(e))
          )
        );
        continue;
      }
      const componentsCtx = sectionCtx.components();
      if (componentsCtx) {
        root.children.push(
          makeSection(
            'Components',
            componentsCtx,
            componentsCtx.OPEN_COMPONENTS().symbol,
            componentsCtx.component().map((c) => schComponentSymbol(c))
          )
        );
        continue;
      }
      const wiresCtx = sectionCtx.wires();
      if (wiresCtx) {
        root.children.push(
          makeSection(
            'Wires',
            wiresCtx,
            wiresCtx.OPEN_WIRES().symbol,
            wiresCtx.wire().map((w) => schWireSymbol(w))
          )
        );
        continue;
      }
      const diagramsCtx = sectionCtx.diagrams();
      if (diagramsCtx) {
        root.children.push(
          makeSection(
            'Diagrams',
            diagramsCtx,
            diagramsCtx.OPEN_DIAGRAMS().symbol,
            diagramsCtx.entry().map((e) => schEntrySymbol(e))
          )
        );
        continue;
      }
      const paintingsCtx = sectionCtx.paintings();
      if (paintingsCtx) {
        root.children.push(
          makeSection(
            'Paintings',
            paintingsCtx,
            paintingsCtx.OPEN_PAINTINGS().symbol,
            paintingsCtx.entry().map((e) => schEntrySymbol(e))
          )
        );
      }
    }

    return [root];
  } catch {
    // при неудачном разборе — резервное дерево на основе регулярных выражений
    return documentSymbols(document);
  }
}

/**
 * Символ элемента секции <Properties>: структурированные свойства `View`
 * и `Grid` (с разобранными полями) либо произвольное свойство
 * `<Имя=значение>`.
 */
function schPropertyItemSymbol(ctx: PropertyItemContext): vscode.DocumentSymbol {
  const viewCtx = ctx.view();
  if (viewCtx) {
    return schViewSymbol(viewCtx);
  }
  const gridCtx = ctx.grid();
  if (gridCtx) {
    return schGridSymbol(gridCtx);
  }
  return schPropertySymbol(ctx.property()!);
}

/** Символ строки свойства `<Имя=значение>` секции <Properties>. */
function schPropertySymbol(ctx: PropertyContext): vscode.DocumentSymbol {
  const token = ctx.PROPERTY().symbol;
  const inner = stripAngle(token.text ?? '');
  const eq = inner.indexOf('=');
  const name = eq >= 0 ? inner.slice(0, eq) : inner;
  const value = eq >= 0 ? inner.slice(eq + 1) : '';
  return new vscode.DocumentSymbol(
    name,
    value,
    vscode.SymbolKind.Property,
    tokenRange(token),
    tokenRange(token)
  );
}

/**
 * Символ свойства `<View=...>` с разобранными полями видимой области схемы:
 * x1, y1, x2, y2 — границы области, zoom — масштаб,
 * scrollx, scrolly — смещение прокрутки.
 */
function schViewSymbol(ctx: ViewContext): vscode.DocumentSymbol {
  const symbol = new vscode.DocumentSymbol(
    'View',
    '',
    vscode.SymbolKind.Property,
    contextRange(ctx),
    tokenRange(ctx.VIEW_OPEN().symbol)
  );
  pushAttributes(symbol, [
    attributeSymbol('x1', ctx._x1),
    attributeSymbol('y1', ctx._y1),
    attributeSymbol('x2', ctx._x2),
    attributeSymbol('y2', ctx._y2),
    attributeSymbol('zoom', ctx._zoom),
    attributeSymbol('scrollx', ctx._scrollx),
    attributeSymbol('scrolly', ctx._scrolly),
  ]);
  return symbol;
}

/**
 * Символ свойства `<Grid=...>` с разобранными полями сетки:
 * stepx, stepy — шаг по X и Y, show — признак отображения.
 */
function schGridSymbol(ctx: GridContext): vscode.DocumentSymbol {
  const symbol = new vscode.DocumentSymbol(
    'Grid',
    '',
    vscode.SymbolKind.Property,
    contextRange(ctx),
    tokenRange(ctx.GRID_OPEN().symbol)
  );
  pushAttributes(symbol, [
    attributeSymbol('stepx', ctx._stepx),
    attributeSymbol('stepy', ctx._stepy),
    attributeSymbol('show', ctx._show),
  ]);
  return symbol;
}

/**
 * Символ компонента секции <Components> с разобранными атрибутами.
 * Имя — `RefDes (Тип)`, дочерние узлы — поля компонента
 * (active, x, y, dx, dy, mirror, rotate) и его атрибуты attr{value, visible}.
 */
function schComponentSymbol(ctx: ComponentContext): vscode.DocumentSymbol {
  const typeToken = ctx.type().IDENT().symbol;
  const refdesCtx = ctx.refdes();
  const refdesToken = refdesCtx.IDENT()?.symbol ?? refdesCtx.STAR()?.symbol;
  const refdes = refdesToken?.text ?? '';
  const type = typeToken.text ?? '';
  const named = refdes.length > 0 && refdes !== '*';
  const symbol = new vscode.DocumentSymbol(
    named ? `${refdes} (${type})` : type,
    type,
    vscode.SymbolKind.Object,
    contextRange(ctx),
    tokenRange(ctx.LT().symbol)
  );

  pushAttributes(symbol, [
    attributeSymbol('active', ctx.active().INT().symbol),
    attributeSymbol('x', ctx.x().INT().symbol),
    attributeSymbol('y', ctx.y().INT().symbol),
    attributeSymbol('dx', ctx.dx().INT().symbol),
    attributeSymbol('dy', ctx.dy().INT().symbol),
    attributeSymbol('mirror', ctx.mirror().INT().symbol),
    attributeSymbol('rotate', ctx.rotate().INT().symbol),
  ]);

  for (const attrCtx of ctx.attr()) {
    symbol.children.push(schAttrSymbol(attrCtx));
  }

  return symbol;
}

/**
 * Символ атрибута компонента `"value" visible`: имя — значение атрибута,
 * описание — признак видимости (visible/hidden).
 */
function schAttrSymbol(ctx: AttrContext): vscode.DocumentSymbol {
  const valueToken = ctx.STRING().symbol;
  const visibleToken = ctx.visible().INT().symbol;
  return new vscode.DocumentSymbol(
    stripQuotes(valueToken.text ?? ''),
    visibleToken.text === '1' ? 'visible' : 'hidden',
    vscode.SymbolKind.Property,
    contextRange(ctx),
    tokenRange(valueToken)
  );
}

/** Символ строки элемента секции <Symbol>. */
function schSymbolEntrySymbol(ctx: SymbolEntryContext): vscode.DocumentSymbol {
  const token = (
    ctx.SYM_ID() ??
    ctx.SYM_PORT() ??
    ctx.SYM_LINE() ??
    ctx.SYM_PRIM() ??
    ctx.SYM_OTHER()
  )!.symbol;
  return schLineSymbol(token, 'field');
}

/** Символ строки проводника секции <Wires>. */
function schWireSymbol(ctx: WireContext): vscode.DocumentSymbol {
  const label =
    `${ctx._x1.text} ${ctx._y1.text} → ${ctx._x2.text} ${ctx._y2.text}`;
  return new vscode.DocumentSymbol(
    label,
    'wire',
    vscode.SymbolKind.Field,
    contextRange(ctx),
    tokenRange(ctx.WLT().symbol)
  );
}

/**
 * Отрезок проводника секции <Wires> — электрическое соединение схемы.
 *
 * Координаты заданы в единицах схемы Qucs (см. модель
 * `.codeassistant/skills/el/qucs/sch.m`):
 *  - `coord:unit.geometric = mil/10` — 1 единица координат = 10 mil;
 *  - `axes.Y = top-down` — ось Y направлена вниз (экранная СК, как в SVG).
 */
export interface SchWire {
  /** координата X начала, единицы схемы */
  x1: number;
  /** координата Y начала, единицы схемы */
  y1: number;
  /** координата X конца, единицы схемы */
  x2: number;
  /** координата Y конца, единицы схемы */
  y2: number;
  /** метка цепи (label) или пустая строка */
  label: string;
  /** координата X отрисовки метки (labelx), единицы схемы; задана при метке */
  labelX?: number;
  /** координата Y отрисовки метки (labely), единицы схемы; задана при метке */
  labelY?: number;
  /** расстояние точки привязки метки (shift) вдоль линии, единицы схемы */
  shift?: number;
  /** начальное напряжение цепи (start_voltage), напр. "0" */
  startVoltage?: string;
  /** цвет проводника (напр. '#ff0000'); не задан — цвет по умолчанию (0) */
  color?: string;
  /** толщина линии проводника; задаётся только вместе с цветом */
  lineWidth?: number;
}

/**
 * Извлекает проводники секции <Wires> .sch-документа по ANTLR-дереву
 * разбора. Координаты возвращаются в единицах схемы (см. {@link SchWire}).
 * При ошибке разбора используется резервный regex-разбор
 * ({@link regexWires}).
 */
export function schWires(document: vscode.TextDocument): SchWire[] {
  const wires: SchWire[] = [];
  try {
    const lexer = new schLexer(CharStreams.fromString(document.getText()));
    const parser = new schParser(new CommonTokenStream(lexer));
    lexer.removeErrorListeners();
    parser.removeErrorListeners();

    const tree = parser.schematic();
    for (const sectionCtx of tree.section()) {
      const wiresCtx = sectionCtx.wires();
      if (!wiresCtx) {
        continue;
      }
      for (const wireCtx of wiresCtx.wire()) {
        const wire = wireFromContext(wireCtx);
        if (wire) {
          wires.push(wire);
        }
      }
    }
    return wires;
  } catch {
    // при неудачном разборе — резервный разбор регулярными выражениями
    return regexWires(document.getText());
  }
}

/**
 * Строит {@link SchWire} по полям разобранной строки проводника.
 * Возвращает `undefined`, если координаты не являются числами.
 */
function wireFromContext(ctx: WireContext): SchWire | undefined {
  const x1 = Number(ctx._x1.text);
  const y1 = Number(ctx._y1.text);
  const x2 = Number(ctx._x2.text);
  const y2 = Number(ctx._y2.text);
  if (![x1, y1, x2, y2].every((value) => Number.isFinite(value))) {
    return undefined;
  }
  const label = stripQuotes(ctx._label.text ?? '');
  const wire: SchWire = {
    x1,
    y1,
    x2,
    y2,
    label,
  };
  // координаты отрисовки метки (labelx,labely) — задаются при наличии метки
  if (label) {
    const labelX = Number(ctx._labelx.text);
    const labelY = Number(ctx._labely.text);
    if (Number.isFinite(labelX)) {
      wire.labelX = labelX;
    }
    if (Number.isFinite(labelY)) {
      wire.labelY = labelY;
    }
  }
  // расстояние точки привязки метки вдоль линии (shift); 0 — без смещения
  const shift = Number(ctx._shift.text);
  if (Number.isFinite(shift) && shift !== 0) {
    wire.shift = shift;
  }
  // начальное напряжение цепи (start_voltage)
  const startVoltage = stripQuotes(ctx._start_voltage.text ?? '');
  if (startVoltage) {
    wire.startVoltage = startVoltage;
  }
  // цвет: 0 — по умолчанию (атрибут не задаётся), #RGB — заданный
  const color = ctx.color()?.WCOLOR();
  if (color) {
    wire.color = color.text;
  }
  // толщина линии задаётся только вместе с цветом
  const width = ctx.line_width();
  if (width) {
    const value = Number(width.WINT().text);
    if (Number.isFinite(value)) {
      wire.lineWidth = value;
    }
  }
  return wire;
}

/**
 * Разбирает строку проводника `<x1 y1 x2 y2 "метка" ...>` в {@link SchWire}.
 * Возвращает `undefined`, если строка не содержит четырёх числовых координат.
 */
function parseWireText(text: string): SchWire | undefined {
  const tokens = tokenize(stripAngle(text));
  if (tokens.length < 4) {
    return undefined;
  }
  const coords = tokens.slice(0, 4).map((value) => Number(value));
  if (coords.some((value) => !Number.isFinite(value))) {
    return undefined;
  }
  const label = tokens[4] ?? '';
  const wire: SchWire = {
    x1: coords[0],
    y1: coords[1],
    x2: coords[2],
    y2: coords[3],
    label,
  };
  // поля: [x1 y1 x2 y2 label labelx labely shift start_voltage color line_width]
  // координаты отрисовки метки (labelx,labely) — задаются при наличии метки
  if (label && label !== '""') {
    const labelX = Number(tokens[5]);
    const labelY = Number(tokens[6]);
    if (Number.isFinite(labelX)) {
      wire.labelX = labelX;
    }
    if (Number.isFinite(labelY)) {
      wire.labelY = labelY;
    }
  }
  // расстояние точки привязки метки вдоль линии (shift); 0 — без смещения
  if (tokens[7] !== undefined) {
    const shift = Number(tokens[7]);
    if (Number.isFinite(shift) && shift !== 0) {
      wire.shift = shift;
    }
  }
  // начальное напряжение цепи (start_voltage)
  const startVoltage = tokens[8] ?? '';
  if (startVoltage) {
    wire.startVoltage = startVoltage;
  }
  const color = tokens[9];
  if (color && color !== '0') {
    wire.color = color;
  }
  const width = Number(tokens[10]);
  if (tokens[10] !== undefined && Number.isFinite(width)) {
    wire.lineWidth = width;
  }
  return wire;
}

/** Резервный разбор секции <Wires> регулярными выражениями. */
function regexWires(text: string): SchWire[] {
  const wires: SchWire[] = [];
  const section = /<Wires>([\s\S]*?)<\/Wires>/.exec(text);
  if (!section) {
    return wires;
  }
  const re = /<[^<>\r\n]+>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(section[1])) !== null) {
    const wire = parseWireText(match[0]);
    if (wire) {
      wires.push(wire);
    }
  }
  return wires;
}

/** Символ строки-элемента секции <Diagrams> / <Paintings>. */
function schEntrySymbol(ctx: EntryContext): vscode.DocumentSymbol {
  return schLineSymbol(ctx.SECTION_LINE().symbol, 'entry');
}

/** Символ произвольной строки `<...>`: имя — первый токен строки. */
function schLineSymbol(token: Token, detail: string): vscode.DocumentSymbol {
  const inner = stripAngle(token.text ?? '');
  return new vscode.DocumentSymbol(
    tokenize(inner)[0] ?? inner,
    detail,
    vscode.SymbolKind.Field,
    tokenRange(token),
    tokenRange(token)
  );
}

/** Убирает обрамляющие угловые скобки `<` и `>` из строки. */
function stripAngle(text: string): string {
  return text.replace(/^</, '').replace(/>$/, '');
}

/** Убирает обрамляющие двойные кавычки `"` из значения атрибута. */
function stripQuotes(text: string): string {
  return text.length >= 2 && text.startsWith('"') && text.endsWith('"')
    ? text.slice(1, -1)
    : text;
}

/**
 * Строит дерево символов документа `.sch` для панели Outline:
 * корень (файл) -> секции -> элементы (свойства, компоненты, провода).
 * Резервный разбор на основе регулярных выражений.
 */
function documentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
  const lineCount = document.lineCount;
  const text = (n: number): string =>
    n >= 0 && n < lineCount ? document.lineAt(n).text : '';
  const rangeOf = (start: number, end: number): vscode.Range =>
    new vscode.Range(start, 0, end, text(end).length);
  const lineRange = (n: number): vscode.Range => rangeOf(n, n);

  const header = text(0).trim();
  const version = /<Qucs Schematic ([^>]*)>/.exec(header)?.[1] ?? '';
  const root = new vscode.DocumentSymbol(
    'Qucs Schematic',
    version,
    vscode.SymbolKind.File,
    rangeOf(0, Math.max(lineCount - 1, 0)),
    lineRange(0)
  );

  const openRe = /^\s*<([A-Za-z]+)>\s*$/;
  const closeRe = /^\s*<\/([A-Za-z]+)>\s*$/;

  let i = 1;
  while (i < lineCount) {
    const open = openRe.exec(text(i));
    if (!open) {
      i++;
      continue;
    }
    const name = open[1];
    let end = i;
    for (let j = i + 1; j < lineCount; j++) {
      const close = closeRe.exec(text(j));
      if (close && close[1] === name) {
        end = j;
        break;
      }
    }

    const section = new vscode.DocumentSymbol(
      name,
      '',
      SECTION_KINDS[name] ?? vscode.SymbolKind.Namespace,
      rangeOf(i, end),
      lineRange(i)
    );
    for (let j = i + 1; j < end; j++) {
      const child = entrySymbol(name, text(j), j, lineRange);
      if (child) {
        section.children.push(child);
      }
    }
    root.children.push(section);
    i = end + 1;
  }

  return [root];
}

/** Символ для одной строки внутри секции `.sch`-файла. */
function entrySymbol(
  section: string,
  line: string,
  index: number,
  lineRange: (n: number) => vscode.Range
): vscode.DocumentSymbol | undefined {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed[0] !== '<') {
    return undefined;
  }
  const inner = trimmed.replace(/^</, '').replace(/>$/, '');

  if (section === 'Components') {
    const tokens = tokenize(inner);
    if (tokens.length < 2) {
      return undefined;
    }
    const [type, ref] = tokens;
    return new vscode.DocumentSymbol(
      `${ref} (${type})`,
      type,
      vscode.SymbolKind.Object,
      lineRange(index),
      lineRange(index)
    );
  }

  if (section === 'Properties') {
    const eq = inner.indexOf('=');
    const name = eq >= 0 ? inner.slice(0, eq) : inner;
    const value = eq >= 0 ? inner.slice(eq + 1) : '';
    const symbol = new vscode.DocumentSymbol(
      name,
      value,
      vscode.SymbolKind.Property,
      lineRange(index),
      lineRange(index)
    );
    // структурированные свойства View/Grid — добавить разобранные поля
    const fields = value.split(',');
    if (
      (name === 'View' && fields.length === 7) ||
      (name === 'Grid' && fields.length === 3)
    ) {
      const names =
        name === 'View'
          ? ['x1', 'y1', 'x2', 'y2', 'zoom', 'scrollx', 'scrolly']
          : ['stepx', 'stepy', 'show'];
      names.forEach((field, i) => {
        symbol.children.push(
          new vscode.DocumentSymbol(
            field,
            fields[i],
            vscode.SymbolKind.Property,
            lineRange(index),
            lineRange(index)
          )
        );
      });
    }
    return symbol;
  }

  if (section === 'Wires') {
    const t = tokenize(inner);
    const label = t.length >= 4 ? `${t[0]} ${t[1]} → ${t[2]} ${t[3]}` : inner;
    return new vscode.DocumentSymbol(
      label,
      'wire',
      vscode.SymbolKind.Field,
      lineRange(index),
      lineRange(index)
    );
  }

  const t = tokenize(inner);
  return new vscode.DocumentSymbol(
    t[0] ?? inner,
    section,
    vscode.SymbolKind.Field,
    lineRange(index),
    lineRange(index)
  );
}

/** Диапазон VS Code по одному токену ANTLR. */
function tokenRange(token: Token): vscode.Range {
  const row = Math.max(token.line - 1, 0);
  const length = token.text ? token.text.length : 0;
  return new vscode.Range(row, token.charPositionInLine, row, token.charPositionInLine + length);
}

/** Диапазон VS Code по правилу разбора ANTLR (от start до stop). */
function contextRange(context: { start: Token; stop?: Token }): vscode.Range {
  const start = context.start;
  const stop = context.stop ?? start;
  return new vscode.Range(
    Math.max(start.line - 1, 0),
    start.charPositionInLine,
    Math.max(stop.line - 1, 0),
    stop.charPositionInLine + (stop.text ? stop.text.length : 0)
  );
}

/** Символ атрибута (например, `x`, `color`, `refdes`) с его значением. */
function attributeSymbol(
  name: string,
  token: Token | undefined
): vscode.DocumentSymbol | undefined {
  if (token === undefined) {
    return undefined;
  }
  const range = tokenRange(token);
  return new vscode.DocumentSymbol(
    name,
    token.text ?? '',
    vscode.SymbolKind.Property,
    range,
    range
  );
}

/**
 * Строит дерево символов документа `.sym` для панели Outline на основе
 * разобранного ANTLR-дерева: корень (файл) -> секция Symbol -> элементы
 * `.ID` и `Line` с разобранными атрибутами (координаты, цвет, толщина,
 * стиль линии). При ошибке разбора используется резервный regex-разбор.
 */
function symDocumentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
  try {
    const lexer = new symLexer(CharStreams.fromString(document.getText()));
    const parser = new symParser(new CommonTokenStream(lexer));
    lexer.removeErrorListeners();
    parser.removeErrorListeners();

    const tree = parser.symbol();

    const header = tree.header().HEADER().symbol;
    const version = /<Qucs Schematic ([^>]*)>/.exec(header.text ?? '')?.[1] ?? '';
    const root = new vscode.DocumentSymbol(
      'Qucs Schematic',
      version,
      vscode.SymbolKind.File,
      contextRange(tree),
      tokenRange(header)
    );

    const sectionCtx = tree.section();
    const section = new vscode.DocumentSymbol(
      'Symbol',
      '',
      vscode.SymbolKind.Class,
      contextRange(sectionCtx),
      tokenRange(sectionCtx.OPEN_SYMBOL().symbol)
    );

    // <.ID x y refdes> — точка привязки символа
    const idCtx = sectionCtx.id();
    const idX = idCtx._x?.INT().symbol;
    const idY = idCtx._y?.INT().symbol;
    const idRefdes = idCtx.refdes()?.REFDES().symbol;
    const idSymbol = new vscode.DocumentSymbol(
      '.ID',
      joinAttributes([
        idX ? `x=${idX.text}` : undefined,
        idY ? `y=${idY.text}` : undefined,
        idRefdes ? `refdes=${idRefdes.text}` : undefined,
      ]),
      vscode.SymbolKind.Constant,
      contextRange(idCtx),
      tokenRange(idCtx.ID_OPEN().symbol)
    );
    pushAttributes(idSymbol, [
      attributeSymbol('x', idX),
      attributeSymbol('y', idY),
      attributeSymbol('refdes', idRefdes),
    ]);
    section.children.push(idSymbol);

    // <Line x1 y1 x2 y2 #RRGGBB [lw] [ls]> — отрезок линии
    for (const lineCtx of sectionCtx.line()) {
      const x1 = lineCtx._x1?.INT().symbol;
      const y1 = lineCtx._y1?.INT().symbol;
      const x2 = lineCtx._x2?.INT().symbol;
      const y2 = lineCtx._y2?.INT().symbol;
      const color = lineCtx.color()?.COLOR().symbol;
      const lw = lineCtx._lw?.INT().symbol;
      const ls = lineCtx._ls?.INT().symbol;

      const lineSymbol = new vscode.DocumentSymbol(
        'Line',
        joinAttributes([
          x1 ? `x1=${x1.text}` : undefined,
          y1 ? `y1=${y1.text}` : undefined,
          x2 ? `x2=${x2.text}` : undefined,
          y2 ? `y2=${y2.text}` : undefined,
          color ? color.text : undefined,
          lw ? `lw=${lw.text}` : undefined,
          ls ? `ls=${ls.text}` : undefined,
        ]),
        vscode.SymbolKind.Object,
        contextRange(lineCtx),
        tokenRange(lineCtx.LINE_OPEN().symbol)
      );
      pushAttributes(lineSymbol, [
        attributeSymbol('x1', x1),
        attributeSymbol('y1', y1),
        attributeSymbol('x2', x2),
        attributeSymbol('y2', y2),
        attributeSymbol('color', color),
        attributeSymbol('lw', lw),
        attributeSymbol('ls', ls),
      ]);
      section.children.push(lineSymbol);
    }

    root.children.push(section);
    return [root];
  } catch {
    // при неудачном разборе — резервное дерево на основе регулярных выражений
    return documentSymbols(document);
  }
}

/** Склеивает заданные части описания символа, пропуская отсутствующие. */
function joinAttributes(parts: (string | undefined)[]): string {
  return parts.filter((part): part is string => part !== undefined).join(' ');
}

/** Добавляет к символу все определённые атрибуты как дочерние узлы. */
function pushAttributes(
  parent: vscode.DocumentSymbol,
  attributes: (vscode.DocumentSymbol | undefined)[]
): void {
  for (const attribute of attributes) {
    if (attribute) {
      parent.children.push(attribute);
    }
  }
}

/**
 * Строит дерево символов документа `.cir` для панели Outline:
 * корень (файл) -> строки-карты (комментарии, директивы, элементы).
 */
function cirDocumentSymbols(
  document: vscode.TextDocument
): vscode.DocumentSymbol[] {
  const lineCount = document.lineCount;
  const lineRange = (n: number): vscode.Range =>
    new vscode.Range(n, 0, n, document.lineAt(n).text.length);

  const root = new vscode.DocumentSymbol(
    'SPICE Netlist',
    '',
    vscode.SymbolKind.File,
    new vscode.Range(0, 0, Math.max(lineCount - 1, 0), document.lineAt(lineCount - 1).text.length),
    lineRange(0)
  );

  for (let i = 0; i < lineCount; i++) {
    const trimmed = document.lineAt(i).text.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const first = trimmed[0];
    let name = trimmed;
    let detail = 'element';
    let kind = vscode.SymbolKind.Object;

    if (first === '*') {
      detail = 'comment';
      kind = vscode.SymbolKind.String;
    } else if (first === '.') {
      name = /^\.([A-Za-z][A-Za-z0-9_]*)/.exec(trimmed)?.[1] ?? trimmed;
      detail = 'directive';
      kind = vscode.SymbolKind.Key;
    } else if (first === '+') {
      detail = 'continuation';
      kind = vscode.SymbolKind.Field;
    } else {
      const m = /^([A-Za-z][A-Za-z0-9_]*)/.exec(trimmed);
      if (m) {
        name = m[1];
      }
    }

    root.children.push(
      new vscode.DocumentSymbol(
        name,
        detail,
        kind,
        lineRange(i),
        lineRange(i)
      )
    );
  }

  return [root];
}

/** Разбивает строку на токены, сохраняя значения в кавычках как один токен. */
function tokenize(text: string): string[] {
  const tokens: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    tokens.push(match[1] !== undefined ? match[1] : match[2]);
  }
  return tokens;
}

/**
 * Настраивает автоматическое закрытие вкладок текстового редактора, которые
 * не получали фокус дольше заданного времени. Фокус отслеживается по
 * активному редактору (`onDidChangeActiveTextEditor`) и по факту открытия
 * документа. Периодически проверяются все вкладки (`tabGroups`), и те из них,
 * что давно не были активны, закрываются. Закреплённые (pinned) вкладки и
 * вкладки с несохранёнными изменениями не закрываются, чтобы не потерять
 * данные и не сбросить пользовательскую фиксацию вкладок.
 *
 * Настройка: `toe.autoCloseTabs` — таймаут в секундах (по умолчанию `300`);
 * значение `0` отключает авто-закрытие.
 */
function setupAutoCloseTabs(context: vscode.ExtensionContext): void {
  const touch = (editor: vscode.TextEditor | undefined): void => {
    if (editor) {
      lastFocusTime.set(editor.document.uri.toString(), Date.now());
    }
  };

  // отметить время открытия уже открытых документов как текущее
  vscode.workspace.textDocuments.forEach((document) =>
    lastFocusTime.set(document.uri.toString(), Date.now())
  );
  touch(vscode.window.activeTextEditor);

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(touch),
    vscode.workspace.onDidOpenTextDocument((document) =>
      lastFocusTime.set(document.uri.toString(), Date.now())
    ),
    vscode.workspace.onDidCloseTextDocument((document) =>
      lastFocusTime.delete(document.uri.toString())
    )
  );

  const restart = (): void => {
    if (autoCloseTimer) {
      clearInterval(autoCloseTimer);
      autoCloseTimer = undefined;
    }
    if (autoCloseConfig().enabled) {
      autoCloseTimer = setInterval(closeStaleTabs, AUTOCLOSE_POLL_MS);
      autoCloseTimer.unref();
    }
  };

  restart();

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(AUTOCLOSE_SETTING)) {
        restart();
      }
    }),
    new vscode.Disposable(() => {
      if (autoCloseTimer) {
        clearInterval(autoCloseTimer);
        autoCloseTimer = undefined;
      }
    }),
    vscode.commands.registerCommand('toeHelper.toggleAutoCloseTabs', async () => {
      const config = vscode.workspace.getConfiguration();
      const current = config.get<number>(AUTOCLOSE_SETTING, AUTOCLOSE_DEFAULT_SECONDS);
      const enabled = current > 0;
      const next = enabled ? 0 : AUTOCLOSE_DEFAULT_SECONDS;
      await config.update(AUTOCLOSE_SETTING, next, vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage(
        `TOE: авто-закрытие неактивных вкладок ${enabled ? 'выключено' : 'включено'}`
      );
    })
  );
}

/** Читает настройку авто-закрытия вкладок и переводит секунды в миллисекунды. */
function autoCloseConfig(): { enabled: boolean; timeoutMs: number } {
  const config = vscode.workspace.getConfiguration();
  const seconds = config.get<number>(AUTOCLOSE_SETTING, AUTOCLOSE_DEFAULT_SECONDS);
  const enabled = seconds > 0;
  return { enabled, timeoutMs: Math.max(seconds, 0) * 1000 };
}

/**
 * Закрывает вкладки текстового редактора, которые не получали фокус дольше
 * заданного таймаута. Активная вкладка, закреплённые (pinned) вкладки и
 * вкладки с несохранёнными изменениями не закрываются.
 */
function closeStaleTabs(): void {
  const { enabled, timeoutMs } = autoCloseConfig();
  if (!enabled) {
    return;
  }
  const now = Date.now();
  const activeUri = vscode.window.activeTextEditor?.document.uri.toString();

  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      const input = tab.input;
      if (!(input instanceof vscode.TabInputText)) {
        continue;
      }
      // закреплённые (pinned) вкладки не закрываются автоматически
      if (tab.isPinned) {
        lastFocusTime.set(input.uri.toString(), now);
        continue;
      }
      const key = input.uri.toString();
      if (key === activeUri) {
        lastFocusTime.set(key, now);
        continue;
      }
      const last = lastFocusTime.get(key);
      // вкладка ещё не наблюдалась — дать ей полный таймаут
      if (last === undefined) {
        lastFocusTime.set(key, now);
        continue;
      }
      if (now - last < timeoutMs) {
        continue;
      }
      // не закрывать вкладку с несохранёнными изменениями
      const document = vscode.workspace.textDocuments.find(
        (doc) => doc.uri.toString() === key
      );
      if (document && document.isDirty) {
        lastFocusTime.set(key, now);
        continue;
      }
      void vscode.window.tabGroups.close(tab);
      lastFocusTime.delete(key);
    }
  }
}

/** Является ли язык документа поддерживаемым расширением (.sch/.sym/.cir). */
export function isSupportedLanguage(languageId: string | undefined): boolean {
  return (
    languageId === SCH_LANGUAGE ||
    languageId === SYM_LANGUAGE ||
    languageId === CIR_LANGUAGE
  );
}

/** Вызывается при деактивации расширения. */
export function deactivate(): void {
  diagnostics?.dispose();
  diagnostics = undefined;
}
