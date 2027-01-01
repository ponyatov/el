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
import { schParser } from './sch/schParser';
import { symLexer } from './sym/symLexer';
import { symParser } from './sym/symParser';
import { cirLexer } from './cir/cirLexer';
import { cirParser } from './cir/cirParser';

/** Идентификаторы языков из package.json (contributes.languages). */
const SCH_LANGUAGE = 'sch';
const SYM_LANGUAGE = 'sym';
const CIR_LANGUAGE = 'cir';
/** Источник диагностик, отображаемый в панели Problems. */
const DIAGNOSTIC_SOURCE = 'toe';

let diagnostics: vscode.DiagnosticCollection | undefined;

/**
 * Вызывается при активации расширения (события `onLanguage:sch`,
 * `onLanguage:sym` и `onLanguage:cir`). Регистрирует проверку синтаксиса
 * `.sch`-, `.sym`- и `.cir`-файлов сгенерированными ANTLR4-парсерами из
 * грамматик `src/sch/sch.g4`, `src/sym/sym.g4` и `src/cir/cir.g4`.
 */
export function activate(context: vscode.ExtensionContext): void {
  diagnostics = vscode.languages.createDiagnosticCollection(DIAGNOSTIC_SOURCE);
  context.subscriptions.push(diagnostics);

  const validate = (document: vscode.TextDocument): void => {
    if (diagnostics === undefined) {
      return;
    }
    if (
      document.languageId !== SCH_LANGUAGE &&
      document.languageId !== SYM_LANGUAGE &&
      document.languageId !== CIR_LANGUAGE
    ) {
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

  // панель Outline: дерево символов для .sch-файлов
  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider(
      { language: SCH_LANGUAGE },
      { provideDocumentSymbols: (document) => documentSymbols(document) }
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

/**
 * Строит дерево символов документа `.sch` для панели Outline:
 * корень (файл) -> секции -> элементы (свойства, компоненты, провода).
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
    return new vscode.DocumentSymbol(
      name,
      value,
      vscode.SymbolKind.Property,
      lineRange(index),
      lineRange(index)
    );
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

/** Вызывается при деактивации расширения. */
export function deactivate(): void {
  diagnostics?.dispose();
  diagnostics = undefined;
}
