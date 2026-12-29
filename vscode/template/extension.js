// минимальное расширение VSCode (шаблон)
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

const vscode = require('vscode');

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
    context.subscriptions.push(
        vscode.commands.registerCommand('template.hello', () => {
            vscode.window.showInformationMessage('template: hello');
        })
    );
}

function deactivate() {
}

module.exports = { activate, deactivate };
