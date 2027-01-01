import * as path from 'path';
import { runTests } from '@vscode/test-electron';

/**
 * Точка входа тестов расширения: скачивает VS Code (если нужно) и запускает
 * Mocha-тесты из `src/test/suite/` в отдельном окне Extension Development Host.
 */
async function main(): Promise<void> {
  try {
    const extensionDevelopmentPath = path.resolve(__dirname, '../../');
    const extensionTestsPath = path.resolve(__dirname, './suite/index');

    await runTests({ extensionDevelopmentPath, extensionTestsPath });
  } catch (err) {
    console.error('Не удалось запустить тесты расширения:', err);
    process.exit(1);
  }
}

void main();
