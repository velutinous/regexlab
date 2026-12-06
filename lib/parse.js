// Parse a regular expression into an abstract syntax tree.
//
// The grammar, lowest precedence first:
//   alt    := concat ('|' concat)*
//   concat := repeat*
//   repeat := atom ('*' | '+' | '?')*        (postfix, greedy)
//   atom   := '(' alt ')' | class | '.' | '^' | '$' | literal
//
// Supported: literals, '.' (any char but newline), character classes
// [abc] [a-z] [^...] with ranges and escapes, groups '( )', alternation '|',
// quantifiers '* + ?' and bounded '{m}' '{m,}' '{m,n}', anchors '^' '$',
// and backslash escapes (\d \w \s and their negations, \n \t, and \. \* etc).
//
// Node kinds: char, any, class, concat, alt, star, plus, opt, repeat, anchor,
// empty. Pure and browser-safe.

export function parse(src) {
  return new Parser(src).parseAlt(true);
}

class Parser {
  constructor(src) { this.s = src; this.i = 0; }
  peek() { return this.s[this.i]; }
  next() { return this.s[this.i++]; }
  eof() { return this.i >= this.s.length; }

  parseAlt(top = false) {
    const parts = [this.parseConcat()];
    while (this.peek() === "|") { this.next(); parts.push(this.parseConcat()); }
    if (top && !this.eof()) throw new Error(`unexpected "${this.peek()}" at position ${this.i}`);
    return parts.length === 1 ? parts[0] : { type: "alt", options: parts };
  }

  parseConcat() {
    const items = [];
    while (!this.eof() && this.peek() !== "|" && this.peek() !== ")") {
      items.push(this.parseRepeat());
    }
    if (items.length === 0) return { type: "empty" };
    return items.length === 1 ? items[0] : { type: "concat", items };
  }

  parseRepeat() {
    let node = this.parseAtom();
    for (;;) {
      const c = this.peek();
      if (c === "*") { this.next(); node = { type: "star", node }; }
      else if (c === "+") { this.next(); node = { type: "plus", node }; }
      else if (c === "?") { this.next(); node = { type: "opt", node }; }
      else if (c === "{") {
        const saved = this.i;
        const bound = this.tryBound();
        if (!bound) { this.i = saved; break; } // a literal '{'
        node = { type: "repeat", node, min: bound.min, max: bound.max };
      } else break;
    }
    return node;
  }

  tryBound() {
    if (this.peek() !== "{") return null;
    this.next();
    let min = "";
    while (/[0-9]/.test(this.peek() || "")) min += this.next();
    if (min === "") return null;
    let max = min;
    if (this.peek() === ",") {
      this.next();
      max = "";
      while (/[0-9]/.test(this.peek() || "")) max += this.next();
    }
    if (this.peek() !== "}") return null;
    this.next();
    return { min: Number(min), max: max === "" ? Infinity : Number(max) };
  }

  parseAtom() {
    const c = this.peek();
    if (c === "(") {
      this.next();
      const inner = this.parseAlt();
      if (this.next() !== ")") throw new Error("unbalanced '('");
      return inner;
    }
    if (c === "[") return this.parseClass();
    if (c === ".") { this.next(); return { type: "any" }; }
    if (c === "^") { this.next(); return { type: "anchor", at: "start" }; }
    if (c === "$") { this.next(); return { type: "anchor", at: "end" }; }
    if (c === "\\") return this.parseEscape();
    if (c === ")" || c === undefined) throw new Error("unexpected end of pattern");
    if (c === "*" || c === "+" || c === "?") throw new Error(`nothing to repeat at position ${this.i}`);
    this.next();
    return { type: "char", ch: c };
  }

  parseEscape() {
    this.next(); // backslash
    const c = this.next();
    if (c === undefined) throw new Error("trailing backslash");
    const cls = escapeClass(c);
    if (cls) return cls;
    return { type: "char", ch: unescapeChar(c) };
  }

  parseClass() {
    this.next(); // [
    let negate = false;
    if (this.peek() === "^") { this.next(); negate = true; }
    const ranges = [];
    const singles = [];
    const classes = [];
    // A ']' right after '[' or '[^' is a literal ']'.
    if (this.peek() === "]") { singles.push("]"); this.next(); }
    while (!this.eof() && this.peek() !== "]") {
      let lo;
      if (this.peek() === "\\") {
        this.next();
        const e = this.next();
        const cls = escapeClass(e);
        if (cls) { classes.push(cls); continue; }
        lo = unescapeChar(e);
      } else {
        lo = this.next();
      }
      if (this.peek() === "-" && this.s[this.i + 1] !== "]" && this.i + 1 < this.s.length) {
        this.next(); // -
        let hi;
        if (this.peek() === "\\") { this.next(); hi = unescapeChar(this.next()); }
        else hi = this.next();
        ranges.push([lo, hi]);
      } else {
        singles.push(lo);
      }
    }
    if (this.next() !== "]") throw new Error("unbalanced '['");
    return { type: "class", negate, ranges, singles, classes };
  }
}

// \d \w \s etc. → a class node (or null if not a class escape).
function escapeClass(c) {
  const map = {
    d: { ranges: [["0", "9"]], singles: [], negate: false },
    D: { ranges: [["0", "9"]], singles: [], negate: true },
    w: { ranges: [["a", "z"], ["A", "Z"], ["0", "9"]], singles: ["_"], negate: false },
    W: { ranges: [["a", "z"], ["A", "Z"], ["0", "9"]], singles: ["_"], negate: true },
    s: { ranges: [], singles: [" ", "\t", "\n", "\r", "\f", "\v"], negate: false },
    S: { ranges: [], singles: [" ", "\t", "\n", "\r", "\f", "\v"], negate: true },
  };
  const m = map[c];
  if (!m) return null;
  return { type: "class", negate: m.negate, ranges: m.ranges, singles: m.singles, classes: [] };
}

function unescapeChar(c) {
  const map = { n: "\n", t: "\t", r: "\r", f: "\f", v: "\v", 0: "\0" };
  return map[c] ?? c;
}

/** Does a single character match a class node? (classes nested in classes too.) */
export function classMatches(node, ch) {
  if (ch === undefined) return false;
  let hit = node.singles.includes(ch);
  if (!hit) for (const [lo, hi] of node.ranges) if (ch >= lo && ch <= hi) { hit = true; break; }
  if (!hit && node.classes) for (const sub of node.classes) if (classMatches(sub, ch)) { hit = true; break; }
  return node.negate ? !hit : hit;
}
