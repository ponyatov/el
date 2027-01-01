import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';
import { schWires } from '../../extension';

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

  test('.sch с компонентами не содержит диагностик', async () => {
    const document = await open('sch', 'components.sch');
    await vscode.window.showTextDocument(document);
    await vscode.commands.executeCommand('toeHelper.checkSyntax');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.strictEqual(vscode.languages.getDiagnostics(document.uri).length, 0);
  });

  test('outline .sch показывает атрибуты компонентов', async () => {
    const document = await open('sch', 'components.sch');
    await vscode.window.showTextDocument(document);

    const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
      'vscode.executeDocumentSymbolProvider',
      document.uri
    );
    assert.ok(symbols && symbols.length > 0, 'ожидались символы Outline');

    const root = symbols[0];
    const components = root.children.find((s) => s.name === 'Components');
    assert.ok(components, 'нет секции Components в Outline');

    const r1 = components!.children.find((s) => s.name.startsWith('R1'));
    assert.ok(r1, 'нет компонента R1 в Outline');

    const attributes = r1!.children.map((child) => child.name);
    for (const name of ['active', 'x', 'y', 'dx', 'dy', 'mirror', 'rotate']) {
      assert.ok(attributes.includes(name), `нет атрибута ${name} у R1`);
    }
    assert.ok(
      attributes.includes('1 kOhm'),
      'нет разобранного значения атрибута "1 kOhm" у R1'
    );

    const gnd = components!.children.find((s) => s.name === 'GND');
    assert.ok(gnd, 'нет компонента GND в Outline');
    assert.ok(
      gnd!.children.some((child) => child.name === 'x'),
      'нет атрибута x у GND'
    );
  });

  test('разбирает проводники секции Wires .sch-схемы', async () => {
    const document = await open('sch', 'components.sch');
    const wires = schWires(document);

    assert.strictEqual(wires.length, 2, 'ожидались два проводника');
    assert.deepStrictEqual(
      wires[0],
      { x1: 220, y1: 190, x2: 220, y2: 210, label: '' },
      'неверные координаты первого проводника'
    );
    assert.deepStrictEqual(
      wires[1],
      { x1: 220, y1: 270, x2: 220, y2: 320, label: '' },
      'неверные координаты второго проводника'
    );
  });

  test('корректный .sch (none) не содержит диагностик', async () => {
    const document = await open('sch', 'none.sch');
    await vscode.window.showTextDocument(document);
    await vscode.commands.executeCommand('toeHelper.checkSyntax');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.strictEqual(vscode.languages.getDiagnostics(document.uri).length, 0);
  });

  test('outline .sch разбирает поля View и Grid', async () => {
    const document = await open('sch', 'none.sch');
    await vscode.window.showTextDocument(document);

    const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
      'vscode.executeDocumentSymbolProvider',
      document.uri
    );
    assert.ok(symbols && symbols.length > 0, 'ожидались символы Outline');

    const properties = symbols[0].children.find((s) => s.name === 'Properties');
    assert.ok(properties, 'нет секции Properties в Outline');

    const view = properties!.children.find((s) => s.name === 'View');
    assert.ok(view, 'нет свойства View в Outline');
    const viewFields = view!.children.map((child) => child.name);
    for (const name of ['x1', 'y1', 'x2', 'y2', 'zoom', 'scrollx', 'scrolly']) {
      assert.ok(viewFields.includes(name), `нет поля ${name} у View`);
    }

    const grid = properties!.children.find((s) => s.name === 'Grid');
    assert.ok(grid, 'нет свойства Grid в Outline');
    const gridFields = grid!.children.map((child) => child.name);
    for (const name of ['stepx', 'stepy', 'show']) {
      assert.ok(gridFields.includes(name), `нет поля ${name} у Grid`);
    }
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
