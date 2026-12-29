// минимальное расширение VSCode (шаблон)
// (c) Dmitry Ponyatov <dponyatov@gmail.com> 2026 MIT

const vscode = require('vscode');
const { VedEditor } = require('./editor');

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
    const editor = new VedEditor(context);
    context.subscriptions.push(editor);

    context.subscriptions.push(
        vscode.commands.registerCommand('ved.hello', () => {
            vscode.window.showInformationMessage('ved: hello');
        })
    );

    const openVed = (doc) => {
        if (doc && doc.languageId === 'ved') editor.open(doc);
    };

    context.subscriptions.push(
        vscode.workspace.onDidOpenTextDocument(openVed)
    );

    // документы, уже открытые к моменту активации расширения
    vscode.workspace.textDocuments.forEach(openVed);
}

function deactivate() {
}

module.exports = { activate, deactivate };
