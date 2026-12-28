const $ = (id) => document.getElementById(id);
const book = new Book();
const bookHistory = new History(book);
const selection = new Selection();
const view = new View({ scroller: $('scroller'), space: $('space'), canvas: $('grid') }, book.sheets[0], selection);
new Input($('editor'), { message: $('message'), sheet: book.sheets[0], history: bookHistory, view, selection });
