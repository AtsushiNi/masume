// テスト専用の、小さなXMLの読み取り。ブラウザの DOMParser の代わり。本物は tools/browser-check.mjs で試す
const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescape = (s) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (_, hex, dec, name) => (name ? NAMED[name] : String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10))));
const split = (name) => (name.includes(':') ? name.split(':') : [null, name]);

class Node {
  constructor(name, attributes = []) {
    [this.prefix, this.localName] = split(name);
    this.attributes = attributes;
    this.childNodes = [];
  }

  get children() {
    return this.childNodes.filter((node) => typeof node !== 'string');
  }

  get textContent() {
    return this.childNodes.map((node) => (typeof node === 'string' ? node : node.textContent)).join('');
  }

  get documentElement() {
    return this.children[0];
  }

  getAttribute(name) {
    return this.attributes.find((attribute) => attribute.name === name)?.value ?? null;
  }

  getElementsByTagNameNS(_, name) {
    return this.children.flatMap((node) => [...(node.localName === name ? [node] : []), ...node.getElementsByTagNameNS('*', name)]);
  }
}

/** @param {(message: string) => Error} fail */
export const xmlParser = (fail) => (source) => {
  const text = source.replace(/\r\n?/g, '\n'); // XMLの決まり。文字の中の改行も、読むときにそろう
  const stack = [new Node('#document')];
  for (const [, comment, cdata, close, name, inside, empty, plain] of text.matchAll(/(<!--[^]*?-->|<\?[^]*?\?>)|<!\[CDATA\[([^]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+|<)/g)) {
    if (comment) continue;
    if (plain === '<') throw fail('XMLが壊れています');
    if (name) {
      const attributes = Array.from(inside.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g), ([, key, a, b]) => ({ name: key, prefix: split(key)[0], localName: split(key)[1], value: unescape(a ?? b) }));
      const node = new Node(name, attributes);
      stack.at(-1).childNodes.push(node);
      if (!empty) stack.push(node);
    } else if (close) {
      const node = stack.pop();
      if ((node.prefix ? `${node.prefix}:` : '') + node.localName !== close) throw fail('XMLが壊れています');
    } else stack.at(-1).childNodes.push(cdata ?? unescape(plain));
  }
  if (stack.length !== 1 || !stack[0].children.length) throw fail('XMLが壊れています');
  return stack[0];
};
