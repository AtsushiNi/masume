const $ = (id) => document.getElementById(id);
const book = new Book();
const bookHistory = new History(book);
const selection = new Selection();
layWashi();
const seasons = new SeasonPicker($('seasons'));
const view = new View({ scroller: $('scroller'), space: $('space'), canvas: $('grid') }, book.sheets[0], selection);
const tree = new TreePanel($('tree'));
new Input($('editor'), { tools: new Toolbar($('tools')), seasons, scenery: new Scenery($('scenery')), bar: $('formula'), address: $('address'), message: $('message'), tree, menu: new Menu($('menu')), sheet: book.sheets[0], history: bookHistory, view, selection });
