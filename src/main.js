const sheet = new Sheet();
const sheetHistory = new History(sheet);
const view = new View(document.getElementById('grid'), sheet);
new Input(document.getElementById('editor'), { sheet, history: sheetHistory, view });
