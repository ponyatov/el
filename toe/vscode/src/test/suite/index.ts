import * as path from 'path';
import Mocha from 'mocha';
import { glob } from 'glob';

/**
 * Запускает все Mocha-тесты (`*.test.js`) из скомпилированного каталога
 * `out/test/suite/` внутри Extension Development Host.
 */
export function run(): Promise<void> {
  const mocha = new Mocha({ ui: 'tdd', color: true, timeout: 20000 });
  const testsRoot = path.resolve(__dirname, '.');

  return new Promise((resolve, reject) => {
    glob('**/*.test.js', { cwd: testsRoot })
      .then((files) => {
        files.forEach((file) => mocha.addFile(path.resolve(testsRoot, file)));
        try {
          mocha.run((failures) => {
            if (failures > 0) {
              reject(new Error(`${failures} тестов завершилось с ошибкой.`));
            } else {
              resolve();
            }
          });
        } catch (err) {
          reject(err);
        }
      })
      .catch(reject);
  });
}
