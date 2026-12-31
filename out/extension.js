"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
const vscode = require("vscode");
const path = require('path');
const pythonTerminalName = 'Python REPL';
const isString = (obj) => typeof obj === 'string';
const delay = (ms) => new Promise(res => setTimeout(res, ms));
let pythonTerminal = null;
let currentFilename = "";
let isrunning = false;
/**
 * @param {import("vscode").TextEditor} editor
 */
function processRegEx(editor, runAllAbove = false) {
    const config = vscode.workspace.getConfiguration('pythonREPL.cell');
    const regex = config.get("blockSymbol", "#.*%%.*");
    const docText = editor.document.getText();
    const docEnd = editor.document.positionAt(docText.length);
    const lineEnd = new vscode.Position(docEnd.line, 0);
    const lineEndOffset = editor.document.offsetAt(lineEnd);
    // position of cursor is "start" of selection
    let offsetCursor = editor.document.offsetAt(editor.selection.start);
    let selectStartOffset = offsetCursor;
    let selectEndOffset = offsetCursor;
    let flags = config.get("regexFlags", "") + "g";
    let lineAdjust = 0;
    if (runAllAbove) {
        selectStartOffset = 0;
        selectEndOffset = offsetCursor;
    }
    // case for cursor at the beginning block symbol. In this case, if not at the last line of the script,
    // cell below the cursor is executed
    else {
        // find start offset
        let regexObj = new RegExp(regex, flags);
        let result;
        selectStartOffset = 0;
        regexObj.lastIndex = 0;
        while ((result = regexObj.exec(docText)) !== null) {
            if (result.index >= offsetCursor || result.index >= lineEndOffset) {
                break;
            }
            selectStartOffset = regexObj.lastIndex;
        }
        // find end offset
        selectEndOffset = editor.document.offsetAt(editor.selection.end);
        regexObj = new RegExp(regex, flags);
        regexObj.lastIndex = selectEndOffset;
        selectEndOffset = docText.length;
        while ((result = regexObj.exec(docText)) !== null) {
            if (result.index >= offsetCursor) {
                selectEndOffset = result.index;
                lineAdjust = 1; // adjust the line by 1 to get rid of regex comment line
                break;
            }
        }
    }
    if (!runAllAbove && ((offsetCursor === selectEndOffset && offsetCursor < lineEndOffset) || selectStartOffset === selectEndOffset)) {
        let regexObj = new RegExp(regex, flags);
        let result;
        selectStartOffset = offsetCursor;
        selectEndOffset = docText.length;
        regexObj.lastIndex = selectStartOffset;
        while ((result = regexObj.exec(docText)) !== null) {
            if (result.index >= offsetCursor + 1) {
                selectEndOffset = result.index;
                lineAdjust = 1; // adjust the line by 1 to get rid of regex comment line
                break;
            }
        }
    }
    let selectStart = editor.document.positionAt(selectStartOffset).line;
    let selectEnd = editor.document.positionAt(selectEndOffset).line - lineAdjust;
    return [selectStart, selectEnd];
}
async function createPythonTerminal() {
    pythonTerminal = vscode.window.terminals.find(terminal => terminal.name === pythonTerminalName);
    const activeTerminalName = vscode.window.activeTerminal?.name;

    if (activeTerminalName === pythonTerminalName) {
        // Do nothing; REPL terminal already exists 
    } else if (activeTerminalName === 'Python') {
        pythonTerminal = vscode.window.activeTerminal;
    } else if (pythonTerminal) {
        // REPL terminal already exists
        pythonTerminal.show(true);
    } else {
        // create python terminal if it doesn't exist
        const editor = vscode.window.activeTextEditor;
        const dirPath = path.dirname(editor.document.uri.fsPath);
        const config = vscode.workspace.getConfiguration('pythonREPL');
        const pythonCommand = config.get("pythonRunCommand", "");
        const terminalOptions = {
            name: pythonTerminalName,
            cwd: dirPath,
            hideFromUser: true
        };
        pythonTerminal = vscode.window.createTerminal(terminalOptions);    
        pythonTerminal.show(true);
        pythonTerminal.sendText(pythonCommand, true);
        await delay(1000);
    }
}
async function saveFileBeforeSend(editor) {
    const config = vscode.workspace.getConfiguration('pythonREPL');
    if (editor.document.isDirty && config.get("saveFileBeforeSend")) {
        await editor.document.save();
    }
}
async function prepareForExecution(editor) {
    if (editor) {
        await createPythonTerminal();      
        await saveFileBeforeSend(editor);
    }
}
function removePythonTerminal() {
    pythonTerminal = null;
    currentFilename = "";
}
// function dedent(text) {
    // const lines = text.replace(/^\n|\n$/g, '').split('\n');
    // const indentation = Math.min(
        // ...lines.filter(line => line.trim()).map(line => line.match(/^[ \t]*/)?.[0].length ?? 0)
    // );
    // return lines.map(line => line.slice(indentation)).join('\n');
// }
/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
    vscode.window.onDidCloseTerminal(function (event) {
        if (event.name === pythonTerminalName) {
            removePythonTerminal();
            // pythonTerminal.show(true);
        }
    });
    function activatePython() {
        createPythonTerminal().then(() => {
            vscode.window.showInformationMessage("Python REPL activated.");
        });
    }
    ;
    async function sendCell() {
        const editor = vscode.window.activeTextEditor;
        const fullfilename = editor.document.fileName;
        const filename = path.basename(editor.document.fileName);
        if (editor) {
            await prepareForExecution(editor);
            let [sL, eL] = processRegEx(editor);
            // const command = `exec("".join(open(r"${filename}").readlines()[${sL}:${eL+1}]))`;
            // const command = `exec(compile("".join(open(r"${filename}").readlines()[${sL}:${eL+1}]), r"${filename}", "exec"))`;
            // const command = `import ast; tree=ast.parse("".join(open(r"${filename}").readlines()[${sL}:${eL+1}]), r"${filename}"); ast.increment_lineno(tree, ${sL}); exec(compile(tree, r"${filename}", "exec"))`;
            const command = `import ast, textwrap; source=textwrap.dedent("".join(open(r"${filename}").readlines()[${sL}:${eL+1}])); tree=ast.parse(source, r"${filename}"); ast.increment_lineno(tree, ${sL}); exec(compile(tree, r"${filename}", "exec"))`;
            // `from itertools import islice; exec("".join(islice(open(r"${filename}"), ${sL}, ${eL + 1})))`;
            // pythonTerminal.sendText(`open(r"${filename}").readlines()[${sL}:${eL+1}]`, true);
            pythonTerminal.sendText(command, true);
        }
    }
    ;
    async function sendSelected() {
        const editor = vscode.window.activeTextEditor;
        if (editor) {
            await prepareForExecution(editor);
            let selection = editor.selection;
            const hasSelection = !selection.isEmpty;
            // const isMultiLine = selection.start.line !== selection.end.line;
            if (hasSelection) {
                const selectedText = editor.document.getText(selection);
                // remove leading/trailing newlines
                // const trimmedText = selectedText.replace(/^(?:\r?\n)+|(?:\r?\n)+$/g, '');
                const trimmedText = selectedText.trim();
                // const trimmedText = dedent(selectedText);
                // vscode.window.showInformationMessage(trimmedText);
                const isMultiLine = trimmedText.includes('\n');
                // remove leading tabs
                // const unindentedText = trimmedText.replace(/^\t{1,10}/gm, '');
                // execute the the selection lines rather than the selection itself
                // this avoids indentation error
                if (isMultiLine) {
                    const fullfilename = editor.document.fileName;
                    const filename = path.basename(editor.document.fileName);
                    const sL = selection.start.line;
                    const eL = selection.end.line;
                    // const command = `exec("".join(open(r"${filename}").readlines()[${sL}:${eL+1}]))`;
                    // const command = `exec(compile("".join(open(r"${filename}").readlines()[${sL}:${eL+1}]), r"${filename}", "exec"))`;
                    // const command = `import ast; tree=ast.parse("".join(open(r"${filename}").readlines()[${sL}:${eL+1}]), r"${filename}"); ast.increment_lineno(tree, ${sL}); exec(compile(tree, r"${filename}", "exec"))`;
                    const command = `import ast, textwrap; source=textwrap.dedent("".join(open(r"${filename}").readlines()[${sL}:${eL+1}])); tree=ast.parse(source, r"${filename}"); ast.increment_lineno(tree, ${sL}); exec(compile(tree, r"${filename}", "exec"))`;
                    pythonTerminal.sendText(command, true);
                } else {
                    pythonTerminal.sendText(trimmedText, true);
                }
            }
        }
    }
    ;
    async function sendCellAndMove() {
        const editor = vscode.window.activeTextEditor;
        const fullfilename = editor.document.fileName;
        const filename = path.basename(editor.document.fileName);
        if (editor) {
            await prepareForExecution(editor);
            const docText = editor.document.getText();
            const [sL, eL] = processRegEx(editor);
            // const command = `exec("".join(open(r"${filename}").readlines()[${sL}:${eL+1}]))`;
            // const command = `exec(compile("".join(open(r"${filename}").readlines()[${sL}:${eL+1}]), r"${filename}", "exec"))`;
            // const command = `import ast; tree=ast.parse("".join(open(r"${filename}").readlines()[${sL}:${eL+1}]), r"${filename}"); ast.increment_lineno(tree, ${sL}); exec(compile(tree, r"${filename}", "exec"))`;
            const command = `import ast, textwrap; source=textwrap.dedent("".join(open(r"${filename}").readlines()[${sL}:${eL+1}])); tree=ast.parse(source, r"${filename}"); ast.increment_lineno(tree, ${sL}); exec(compile(tree, r"${filename}", "exec"))`;
            pythonTerminal.sendText(command, true);
            // move to next cell only if current cell is not the last cell
            let lineEnd = editor.document.positionAt(docText.length).line;
            if (eL < lineEnd - 2) {
                const range = editor.document.lineAt(eL + 2).range;
                editor.selections = [new vscode.Selection(range.start, range.start)];
                editor.revealRange(range);
            }
        }
    }
    ;
    async function sendAllAbove() {
        const editor = vscode.window.activeTextEditor;
        const fullfilename = editor.document.fileName;
        const filename = path.basename(editor.document.fileName);
        if (editor) {
            await prepareForExecution(editor);
            const [sL, eL] = processRegEx(editor, true);
            // const command = `exec("".join(open(r"${filename}").readlines()[${sL}:${eL}]))`;
            const command = `import ast, textwrap; source=textwrap.dedent("".join(open(r"${filename}").readlines()[${sL}:${eL}])); tree=ast.parse(source, r"${filename}"); ast.increment_lineno(tree, ${sL}); exec(compile(tree, r"${filename}", "exec"))`;
            pythonTerminal.sendText(command, true);
        }
    }
    ;
    async function runPythonFile() {
        const config = vscode.workspace.getConfiguration('pythonREPL');
        const pythonCommand = config.get("pythonRunCommand", "");
        const editor = vscode.window.activeTextEditor;
        const fullfilename = editor.document.fileName;
        const filename = path.basename(editor.document.fileName);
        const dirPath = path.dirname(editor.document.uri.fsPath);
        const command = `cd "${dirPath}"; ${pythonCommand} ${filename}`;
        // const command = `cd "${dirPath}"; "${pythonCommand}" "${fullfilename}"`;
        // const command = `cd /d "${dirPath}" && "${pythonCommand}" "${fullfilename}"`;        
        // const command = `cd "${dirPath}"; "${pythonCommand}" "${fullfilename}"`;
        if (editor) {
            await saveFileBeforeSend(editor);
            let newTerminal = vscode.window.terminals.find(terminal => terminal.name === "Python");
            if (newTerminal) {
                newTerminal.show(true);
                // Linux does not need /d argument for cd
                // newTerminal.sendText(`cls; cd /d "${dirPath}"`, true);
                newTerminal.sendText(command, true);
            } else {
                const terminalOptions = {
                    name: "Python",
                    cwd: dirPath,
                    hideFromUser: true
                };
                newTerminal = vscode.window.createTerminal(terminalOptions);    
                newTerminal.show(true);
                newTerminal.sendText(command, true);                
            }
        }
    }
    ;
    context.subscriptions.push(vscode.commands.registerCommand('pythonREPL.activatePython', activatePython));
    context.subscriptions.push(vscode.commands.registerCommand('pythonREPL.runPythonFile', runPythonFile));
    context.subscriptions.push(vscode.commands.registerCommand('pythonREPL.sendCell', sendCell));
    context.subscriptions.push(vscode.commands.registerCommand('pythonREPL.sendCellAndMove', sendCellAndMove));
    context.subscriptions.push(vscode.commands.registerCommand('pythonREPL.sendAllAbove', sendAllAbove));
    context.subscriptions.push(vscode.commands.registerCommand('pythonREPL.sendSelected', sendSelected));
}
exports.activate = activate;
function deactivate() {
}
exports.deactivate = deactivate;
//# sourceMappingURL=extension.js.map