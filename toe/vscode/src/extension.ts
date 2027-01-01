import * as vscode from 'vscode';

/**
 * Вызывается при активации расширения.
 * Регистрируем одну команду, которая показывает сообщение.
 */
export function activate(context: vscode.ExtensionContext): void {
  const disposable = vscode.commands.registerCommand(
    'toeHelper.helloWorld',
    () => {
      const editor = vscode.window.activeTextEditor;
      const info = editor
        ? `Активный файл: ${vscode.workspace.asRelativePath(editor.document.uri)}`
        : 'Нет активного редактора';

      vscode.window.showInformationMessage(`Hello World из TOE Helper! ${info}`);
    }
  );

  context.subscriptions.push(disposable);
}

/** Вызывается при деактивации расширения. */
export function deactivate(): void {}
