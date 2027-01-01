import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import Mocha = require('mocha');

/**
 * Интеграция тестов расширения с панелью Testing (Test Explorer) VS Code.
 *
 * Тесты НЕ скачивают и НЕ запускают отдельный VS Code: Mocha-тесты из
 * скомпилированного каталога `out/test/suite/` выполняются прямо в текущем
 * Extension Host (активном окне VS Code). Контроллер тестов отображается в
 * боковой панели Testing, откуда тесты можно запускать и перезапускать.
 */

/** Каталог со скомпилированными Mocha-тестами (`out/test/suite/`). */
const TESTS_DIR = path.resolve(__dirname, 'suite');

/** Идентификатор контроллера тестов в панели Testing. */
const CONTROLLER_ID = 'toe';
const CONTROLLER_LABEL = 'TOE';

/** Рекурсивно собирает скомпилированные файлы тестов (`*.test.js`). */
function collectTestFiles(dir: string): string[] {
  const files: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTestFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.test.js')) {
      files.push(full);
    }
  }
  return files.sort();
}

/** Создаёт Mocha-инстанс с той же конфигурацией, что и тестовый раннер. */
function newMocha(): Mocha {
  return new Mocha({ ui: 'tdd', color: false, timeout: 20000 });
}

/**
 * Сбрасывает кэш `require` для файлов тестов, чтобы повторная загрузка
 * (обнаружение/повторный запуск) заново регистрировала suite/test.
 */
function clearRequireCache(files: string[]): void {
  for (const file of files) {
    try {
      delete require.cache[require.resolve(file)];
    } catch {
      // файл ещё не загружался — ничего не делаем
    }
  }
}

/** Собирает листовые (запускаемые) элементы дерева тестов. */
function collectLeaves(item: vscode.TestItem, out: vscode.TestItem[]): void {
  if (item.children.size === 0) {
    out.push(item);
  } else {
    item.children.forEach((child) => collectLeaves(child, out));
  }
}

/**
 * Регистрирует контроллер тестов в панели Testing, если скомпилированные
 * тесты присутствуют (в упакованном расширении каталог `out/test/` исключён).
 */
export function registerTestController(
  context: vscode.ExtensionContext
): void {
  const files = collectTestFiles(TESTS_DIR);
  if (files.length === 0) {
    return;
  }

  const controller = vscode.tests.createTestController(
    CONTROLLER_ID,
    CONTROLLER_LABEL
  );
  context.subscriptions.push(controller);

  /** Соответствие `fullTitle()` теста/набора -> элемент дерева Testing. */
  const itemByTitle = new Map<string, vscode.TestItem>();

  /** Обнаружение тестов: загружает файлы и строит дерево элементов. */
  const refresh = (): void => {
    itemByTitle.clear();
    controller.items.replace([]);

    clearRequireCache(files);
    const mocha = newMocha();
    files.forEach((file) => mocha.addFile(file));

    try {
      // загрузка файлов наполняет дерево suite/test без их выполнения;
      // метод помечен protected в типах, но публичен в рантайме Mocha
      (mocha as unknown as { loadFiles(): void }).loadFiles();
    } catch (err) {
      console.error('TOE: не удалось загрузить тесты', err);
      return;
    }

    const build = (
      suite: Mocha.Suite,
      parent: vscode.TestItem | undefined
    ): void => {
      for (const child of suite.suites) {
        const title = child.fullTitle();
        const item = controller.createTestItem(title, child.title);
        itemByTitle.set(title, item);
        if (parent) {
          parent.children.add(item);
        } else {
          controller.items.add(item);
        }
        build(child, item);
      }
      for (const test of suite.tests) {
        const title = test.fullTitle();
        const item = controller.createTestItem(title, test.title);
        itemByTitle.set(title, item);
        if (parent) {
          parent.children.add(item);
        } else {
          controller.items.add(item);
        }
      }
    };
    build(mocha.suite, undefined);
  };

  controller.refreshHandler = refresh;
  refresh();

  controller.createRunProfile(
    'Запустить',
    vscode.TestRunProfileKind.Run,
    (request, token) =>
      runTests(controller, files, itemByTitle, request, token),
    true
  );
}

/** Запускает запрошенные тесты в текущем Extension Host через Mocha. */
function runTests(
  controller: vscode.TestController,
  files: string[],
  itemByTitle: Map<string, vscode.TestItem>,
  request: vscode.TestRunRequest,
  token: vscode.CancellationToken
): Thenable<void> {
  const run = controller.createTestRun(request);

  // какие тесты запрошены к запуску
  const leaves: vscode.TestItem[] = [];
  if (request.include) {
    request.include.forEach((item) => collectLeaves(item, leaves));
  } else {
    controller.items.forEach((item) => collectLeaves(item, leaves));
  }
  const requested = new Set(leaves.map((item) => item.id));
  leaves.forEach((item) => run.enqueued(item));

  return new Promise<void>((resolve) => {
    clearRequireCache(files);
    const mocha = newMocha();
    files.forEach((file) => mocha.addFile(file));

    const runner = mocha.run(() => {
      run.end();
      resolve();
    });

    const find = (test: Mocha.Test): vscode.TestItem | undefined => {
      const item = itemByTitle.get(test.fullTitle());
      return item && requested.has(item.id) ? item : undefined;
    };

    runner.on('test', (test: Mocha.Test) => {
      const item = find(test);
      if (item) {
        run.started(item);
      }
    });
    runner.on('pass', (test: Mocha.Test) => {
      const item = find(test);
      if (item) {
        run.passed(item, test.duration);
      }
    });
    runner.on('fail', (test: Mocha.Test, err: Error) => {
      const item = find(test);
      if (item) {
        run.failed(item, new vscode.TestMessage(err.message), test.duration);
      }
    });
    runner.on('pending', (test: Mocha.Test) => {
      const item = find(test);
      if (item) {
        run.skipped(item);
      }
    });

    token.onCancellationRequested(() => {
      // Mocha не поддерживает прерывание на лету; завершим запуск корректно.
      run.end();
      resolve();
    });
  });
}
