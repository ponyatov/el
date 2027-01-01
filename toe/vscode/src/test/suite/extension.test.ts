import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';

/** Идентификатор расширения из package.json (`publisher.name`). */
const EXTENSION_ID = 'dponyatov.toe';

/** Каталог с фикстурами (.sch/.cir/.sym) в корне проекта расширения. */
const FIXTURES = path.resolve(__dirname, '..', '..', '..', 'test');

/** Полный URI фикстуры внутри каталога `test/`. */
function fixture(...parts: string[]): vscode.Uri {
  return vscode.Uri.file(path.join(FIXTURES, ...parts));
}

/** Открывает документ-фикстуру и возвращает его. */
function open(...parts: string[]): Thenable<vscode.TextDocument> {
  return vscode.workspace.openTextDocument(fixture(...parts));
}

/**
 * Ждёт появления диагностик для документа (расширение запускает проверку
 * синтаксиса асинхронно в обработчике `onDidOpenTextDocument`).
 */
async function waitForDiagnostics(
  uri: vscode.Uri,
  timeout = 10000
): Promise<vscode.Diagnostic[]> {
  const deadline = Date.now() + timeout;
  // дать обработчику открытия документа время выполниться
  await new Promise((resolve) => setTimeout(resolve, 300));
  while (Date.now() < deadline) {
    const diagnostics = vscode.languages.getDiagnostics(uri);
    if (diagnostics.length > 0) {
      return diagnostics;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return vscode.languages.getDiagnostics(uri);
}

suite('TOE extension', () => {
  suiteSetup(async () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(extension, `расширение ${EXTENSION_ID} не найдено`);
    await extension!.activate();
  });

  test('регистрирует команды', async () => {
    const commands = await vscode.commands.getCommands(true);
    assert.ok(
      commands.includes('toeHelper.helloWorld'),
      'нет команды toeHelper.helloWorld'
    );
    assert.ok(
      commands.includes('toeHelper.checkSyntax'),
      'нет команды toeHelper.checkSyntax'
    );
    assert.ok(
      commands.includes('toeHelper.checkSymSyntax'),
      'нет команды toeHelper.checkSymSyntax'
    );
    assert.ok(
      commands.includes('toeHelper.checkCirSyntax'),
      'нет команды toeHelper.checkCirSyntax'
    );
  });

  test('связывает .sch с языком sch', async () => {
    const document = await open('sch', 'valid.sch');
    assert.strictEqual(document.languageId, 'sch');
  });

  test('связывает .sym с языком sym', async () => {
    const document = await open('sym', 'valid.sym');
    assert.strictEqual(document.languageId, 'sym');
  });

  test('связывает .cir с языком cir', async () => {
    const document = await open('cir', 'valid.cir');
    assert.strictEqual(document.languageId, 'cir');
  });

  test('корректный .sch не содержит диагностик', async () => {
    const document = await open('sch', 'valid.sch');
    await vscode.window.showTextDocument(document);
    await vscode.commands.executeCommand('toeHelper.checkSyntax');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.strictEqual(vscode.languages.getDiagnostics(document.uri).length, 0);
  });

  test('корректный .sym не содержит диагностик', async () => {
    const document = await open('sym', 'valid.sym');
    await vscode.window.showTextDocument(document);
    await vscode.commands.executeCommand('toeHelper.checkSymSyntax');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.strictEqual(vscode.languages.getDiagnostics(document.uri).length, 0);
  });

  test('некорректный .cir содержит диагностики', async () => {
    const document = await open('cir', 'invalid.cir');
    await vscode.window.showTextDocument(document);
    const diagnostics = await waitForDiagnostics(document.uri);
    assert.ok(
      diagnostics.length > 0,
      'ожидались диагностики для некорректного .cir'
    );
  });

  test('некорректный .sym содержит диагностики', async () => {
    const document = await open('sym', 'invalid.sym');
    await vscode.window.showTextDocument(document);
    const diagnostics = await waitForDiagnostics(document.uri);
    assert.ok(
      diagnostics.length > 0,
      'ожидались диагностики для некорректного .sym'
    );
  });
});
