// поддержка синтаксиса файлов грамматик .grammar
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

const vscode = require('vscode');
const { registerDefinition } = require('./definition');

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
    // переход к определению правила/типа (F12, Ctrl+Click, Peek Definition)
    registerDefinition(context);

    context.subscriptions.push(
        vscode.commands.registerCommand('grammar.hello', () => {
            vscode.window.showInformationMessage('grammar: hello');
        })
    );

    // явное действие «Go to Definition» для файлов .grammar
    context.subscriptions.push(
        vscode.commands.registerCommand('grammar.gotoDefinition', () =>
            vscode.commands.executeCommand('editor.action.revealDefinition')
        )
    );
}

function deactivate() {
}

module.exports = { activate, deactivate };
