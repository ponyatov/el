import { CharStreams, Token } from 'antlr4ts';
import * as vscode from 'vscode';
import { schLexer } from './sch/schLexer';
import { symLexer } from './sym/symLexer';
import { cirLexer } from './cir/cirLexer';

/**
 * Семантическая токенизация .sch/.sym/.cir.
 *
 * Подсветка строится напрямую по токенам ANTLR-лексеров, синтезированных из
 * грамматик `src/sch/schLexer.g4`, `src/sym/sym.g4` и `src/cir/cir.g4`
 * (сгенерированные классы `schLexer`/`symLexer`/`cirLexer`). Это даёт
 * подсветку, согласованную с диагностикой и Outline, без дублирования
 * правил в TextMate-грамматике.
 *
 * Провайдер накладывается поверх базовой TextMate-грамматики (пакет
 * `syntax/*.tmLanguage.json`): токены, для которых тип не назначен (грубые
 * строки `SECTION_LINE`, `SYM_OTHER`), остаются на подсветке базовой
 * грамматики.
 */

/**
 * Типы семантических токенов (легенда провайдера). Используются
 * стандартные типы VS Code, поэтому отдельная привязка scopes
 * (`semanticTokenScopes`) не требуется.
 */
export const TOKEN_TYPES = [
  'comment',
  'string',
  'number',
  'keyword',
  'operator',
  'variable',
  'property',
  'type',
  'function',
] as const;

/** Модификаторы семантических токенов (легенда провайдера). */
export const TOKEN_MODIFIERS = ['declaration'] as const;

/** Общая легенда семантических токенов для всех трёх языков. */
export const LEGEND = new vscode.SemanticTokensLegend(
  [...TOKEN_TYPES],
  [...TOKEN_MODIFIERS]
);

/** Один распознанный токен до кодирования в формат VS Code. */
interface TokenSpan {
  /** строка с нуля */
  line: number;
  /** символ начала в строке с нуля */
  start: number;
  /** длина в символах */
  length: number;
  /** имя типа из {@link TOKEN_TYPES} */
  type: (typeof TOKEN_TYPES)[number];
  /** имена модификаторов из {@link TOKEN_MODIFIERS} */
  modifiers?: (typeof TOKEN_MODIFIERS)[number][];
}

/** Преобразует токен ANTLR в промежуточное представление {@link TokenSpan}. */
function span(
  token: Token,
  type: TokenSpan['type'],
  modifiers?: TokenSpan['modifiers']
): TokenSpan {
  return {
    line: Math.max(token.line - 1, 0),
    start: Math.max(token.charPositionInLine, 0),
    length: token.text ? token.text.length : 0,
    type,
    modifiers,
  };
}

/**
 * Строит {@link TokenSpan} для фрагмента токена, начиная со смещения `offset`
 * относительно начала токена. Используется для разбиения одного токена-строки
 * свойства `<Имя=значение>` на отдельно подсвечиваемые части (имя, `=`,
 * значение, угловые скобки) по образцу TextMate-грамматики
 * `syntax/sch.tmLanguage.json`.
 */
function subSpan(
  token: Token,
  offset: number,
  length: number,
  type: TokenSpan['type']
): TokenSpan {
  return {
    line: Math.max(token.line - 1, 0),
    start: Math.max(token.charPositionInLine, 0) + offset,
    length,
    type,
  };
}

/**
 * Кодирует список токенов в формат VS Code: по 5 чисел на токен
 * (дельта строки, дельта начала, длина, индекс типа, битовая маска
 * модификаторов). Токены должны идти в порядке позиций.
 */
function encode(spans: TokenSpan[]): vscode.SemanticTokens {
  const data: number[] = [];
  let prevLine = 0;
  let prevStart = 0;
  for (const item of spans) {
    const typeIndex = (TOKEN_TYPES as readonly string[]).indexOf(item.type);
    if (typeIndex < 0 || item.length <= 0) {
      continue;
    }
    let modifierMask = 0;
    for (const name of item.modifiers ?? []) {
      const index = (TOKEN_MODIFIERS as readonly string[]).indexOf(name);
      if (index >= 0) {
        modifierMask |= 1 << index;
      }
    }
    const deltaLine = item.line - prevLine;
    const deltaStart = deltaLine === 0 ? item.start - prevStart : item.start;
    data.push(deltaLine, deltaStart, item.length, typeIndex, modifierMask);
    prevLine = item.line;
    prevStart = item.start;
  }
  return new vscode.SemanticTokens(new Uint32Array(data));
}

/**
 * Перебирает токены лексера в порядке появления, отбрасывая служебные
 * (каналы, отличные от DEFAULT) и EOF.
 */
function lex(lexer: { nextToken(): Token; removeErrorListeners(): void }): Token[] {
  lexer.removeErrorListeners();
  const tokens: Token[] = [];
  for (let token = lexer.nextToken(); token.type !== Token.EOF; token = lexer.nextToken()) {
    if (token.channel === Token.DEFAULT_CHANNEL) {
      tokens.push(token);
    }
  }
  return tokens;
}

/**
 * Токены .sch-файла. Заголовок и теги секций — ключевые слова; свойства —
 * имя — property, `=`/скобки — operator, значение — string (как в
 * TextMate-грамматике `syntax/sch.tmLanguage.json`); элементы <Symbol> —
 * функции; компоненты: тип — type, RefDes — variable(declaration),
 * координаты/флаги — number, значения атрибутов — string. Грубые токены
 * SECTION_LINE/SYM_OTHER не размечиваются и остаются на базовой
 * TextMate-грамматике.
 */
export function schSemanticTokens(text: string): vscode.SemanticTokens {
  const spans: TokenSpan[] = [];
  // число идентификаторов после '<' внутри строки компонента:
  // 0 — тип, 1 — RefDes
  let identCount = 0;

  for (const token of lex(new schLexer(CharStreams.fromString(text)))) {
    switch (token.type) {
      case schLexer.HEADER:
      case schLexer.OPEN_PROPERTIES:
      case schLexer.CLOSE_PROPERTIES:
      case schLexer.OPEN_SYMBOL:
      case schLexer.CLOSE_SYMBOL:
      case schLexer.OPEN_COMPONENTS:
      case schLexer.CLOSE_COMPONENTS:
      case schLexer.OPEN_WIRES:
      case schLexer.CLOSE_WIRES:
      case schLexer.OPEN_DIAGRAMS:
      case schLexer.CLOSE_DIAGRAMS:
      case schLexer.OPEN_PAINTINGS:
      case schLexer.CLOSE_PAINTINGS:
        spans.push(span(token, 'keyword'));
        break;
      case schLexer.VIEW_OPEN:
      case schLexer.GRID_OPEN: {
        // '<View=' / '<Grid=' -> '<' и '=' — операторы, имя — property
        const text = token.text ?? '';
        const nameEnd = text.endsWith('=') ? text.length - 1 : text.length;
        spans.push(subSpan(token, 0, 1, 'operator'));
        if (nameEnd > 1) {
          spans.push(subSpan(token, 1, nameEnd - 1, 'property'));
        }
        if (nameEnd < text.length) {
          spans.push(subSpan(token, nameEnd, text.length - nameEnd, 'operator'));
        }
        break;
      }
      case schLexer.PROPERTY: {
        // '<Имя=значение>' -> '<', '=', '>' — операторы, имя — property,
        // значение — string (как в TextMate-грамматике)
        const text = token.text ?? '';
        const eq = text.indexOf('=');
        const hasGt = text.endsWith('>');
        const end = hasGt ? text.length - 1 : text.length;
        spans.push(subSpan(token, 0, 1, 'operator'));
        if (eq < 0) {
          if (end > 1) {
            spans.push(subSpan(token, 1, end - 1, 'property'));
          }
        } else {
          if (eq > 1) {
            spans.push(subSpan(token, 1, eq - 1, 'property'));
          }
          spans.push(subSpan(token, eq, 1, 'operator'));
          if (end > eq + 1) {
            spans.push(subSpan(token, eq + 1, end - eq - 1, 'string'));
          }
        }
        if (hasGt) {
          spans.push(subSpan(token, text.length - 1, 1, 'operator'));
        }
        break;
      }
      case schLexer.SYM_ID:
      case schLexer.SYM_PORT:
      case schLexer.SYM_LINE:
      case schLexer.SYM_PRIM:
        spans.push(span(token, 'function'));
        break;
      case schLexer.LT:
        identCount = 0;
        spans.push(span(token, 'operator'));
        break;
      case schLexer.GT:
      case schLexer.FIELDS_GT:
      case schLexer.COMMA:
        spans.push(span(token, 'operator'));
        break;
      case schLexer.STRING:
        spans.push(span(token, 'string'));
        break;
      case schLexer.INT:
      case schLexer.FIELDS_NUMBER:
      case schLexer.WINT:
        spans.push(span(token, 'number'));
        break;
      case schLexer.WSTRING:
      case schLexer.WCOLOR:
        spans.push(span(token, 'string'));
        break;
      case schLexer.WLT:
      case schLexer.WGT:
        spans.push(span(token, 'operator'));
        break;
      case schLexer.IDENT:
        spans.push(
          span(
            token,
            identCount === 0 ? 'type' : 'variable',
            identCount === 0 ? undefined : ['declaration']
          )
        );
        identCount++;
        break;
      case schLexer.STAR:
        spans.push(span(token, 'variable', ['declaration']));
        identCount++;
        break;
      default:
        // SECTION_LINE / SYM_OTHER — оставить базовой грамматике
        break;
    }
  }

  return encode(spans);
}

/**
 * Токены .sym-файла. Заголовок и теги секций — keyword; начала элементов
 * .ID/Line — function; цвет — string; RefDes — variable; числа — number.
 */
export function symSemanticTokens(text: string): vscode.SemanticTokens {
  const spans: TokenSpan[] = [];

  for (const token of lex(new symLexer(CharStreams.fromString(text)))) {
    switch (token.type) {
      case symLexer.HEADER:
      case symLexer.OPEN_SYMBOL:
      case symLexer.CLOSE_SYMBOL:
        spans.push(span(token, 'keyword'));
        break;
      case symLexer.ID_OPEN:
      case symLexer.LINE_OPEN:
        spans.push(span(token, 'function'));
        break;
      case symLexer.GT:
        spans.push(span(token, 'operator'));
        break;
      case symLexer.COLOR:
        spans.push(span(token, 'string'));
        break;
      case symLexer.REFDES:
        spans.push(span(token, 'variable', ['declaration']));
        break;
      case symLexer.INT:
        spans.push(span(token, 'number'));
        break;
      default:
        break;
    }
  }

  return encode(spans);
}

/**
 * Токены .cir-файла. Комментарии — comment; директивы — keyword;
 * продолжения строк — operator; элементы (карты) — variable.
 */
export function cirSemanticTokens(text: string): vscode.SemanticTokens {
  const spans: TokenSpan[] = [];

  for (const token of lex(new cirLexer(CharStreams.fromString(text)))) {
    switch (token.type) {
      case cirLexer.COMMENT:
        spans.push(span(token, 'comment'));
        break;
      case cirLexer.DIRECTIVE:
        spans.push(span(token, 'keyword'));
        break;
      case cirLexer.CONTINUATION:
        spans.push(span(token, 'operator'));
        break;
      case cirLexer.ELEMENT:
        spans.push(span(token, 'variable'));
        break;
      default:
        break;
    }
  }

  return encode(spans);
}

/** Провайдер семантических токенов поверх функции построения токенов. */
export function makeSemanticTokensProvider(
  build: (text: string) => vscode.SemanticTokens
): vscode.DocumentSemanticTokensProvider {
  return {
    provideDocumentSemanticTokens(document: vscode.TextDocument): vscode.SemanticTokens {
      try {
        return build(document.getText());
      } catch {
        // при ошибке лексера не ломать подсветку — отдать пустой набор
        return new vscode.SemanticTokens(new Uint32Array());
      }
    },
  };
}
