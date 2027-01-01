/**
 * Тесты расширения запускаются из VS Code через панель Testing (Test Explorer).
 *
 * Контроллер тестов регистрируется в `src/test/controller.ts` и выполняет
 * Mocha-тесты из `out/test/suite/` прямо в текущем Extension Host — без
 * скачивания VS Code и без запуска отдельного окна Extension Development Host.
 *
 * Эта CLI-точка входа оставлена для совместимости с `npm test`: она лишь
 * напоминает, где запускать тесты, и ничего не загружает из сети.
 */
function main(): void {
  console.log(
    'Тесты TOE запускаются в VS Code: панель "Testing" (Test Explorer) → "TOE".'
  );
}

void main();
