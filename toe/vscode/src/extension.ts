import * as vscode from 'vscode';
import {
  ANTLRErrorListener,
  CharStreams,
  CommonTokenStream,
  RecognitionException,
  Recognizer,
} from 'antlr4ts';
import { schLexer } from './sch/schLexer';
import { schParser } from './sch/schParser';

/** Идентификатор языка из package.json (contributes.languages). */
const SCH_LANGUAGE = 'sch';
/** Источник диагностик, отображаемый в панели Problems. */
const DIAGNOSTIC_SOURCE = 'sch';

let diagnostics: vscode.DiagnosticCollection | undefined;

/**
 * Вызывается при активации расширения (событие `onLanguage:sch`).
 * Регистрирует проверку синтаксиса `.sch`-файлов сгенерированным
 * ANTLR4-парсером из грамматики `src/sch/sch.g4`.
 */
export function activate(context: vscode.ExtensionContext): void {
  diagnostics = vscode.languages.createDiagnosticCollection(DIAGNOSTIC_SOURCE);
  context.subscriptions.push(diagnostics);

  const validate = (document: vscode.TextDocument): void => {
    if (document.languageId !== SCH_LANGUAGE || diagnostics === undefined) {
      return;
    }
    diagnostics.set(document.uri, parseDiagnostics(document));
  };

  // проверить уже открытые .sch-документы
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
    vscode.commands.registerCommand('toeHelper.helloWorld', () => {
      const editor = vscode.window.activeTextEditor;
      const info = editor
        ? `Активный файл: ${vscode.workspace.asRelativePath(editor.document.uri)}`
        : 'Нет активного редактора';

      vscode.window.showInformationMessage(`Hello World из TOE Helper! ${info}`);
    })
  );
}

/**
 * Разбирает текст документа грамматикой `sch.g4` и возвращает найденные
 * синтаксические ошибки в виде диагностик VS Code.
 */
function parseDiagnostics(document: vscode.TextDocument): vscode.Diagnostic[] {
  const problems: vscode.Diagnostic[] = [];

  const listener: ANTLRErrorListener<any> = {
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

  const lexer = new schLexer(CharStreams.fromString(document.getText()));
  const parser = new schParser(new CommonTokenStream(lexer));

  lexer.removeErrorListeners();
  lexer.addErrorListener(listener);
  parser.removeErrorListeners();
  parser.addErrorListener(listener);

  parser.schematic();

  return problems;
}

/** Вызывается при деактивации расширения. */
export function deactivate(): void {
  diagnostics?.dispose();
  diagnostics = undefined;
}
