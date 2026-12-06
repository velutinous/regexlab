// Build a nondeterministic finite automaton from a regex AST, by Thompson's
// construction. Every AST node becomes a small NFA fragment with one entry and
// one exit, wired together with epsilon (empty) transitions. The result is a
// flat list of states, which the matcher simulates and the demo draws.
//
// A transition carries a label describing what it consumes:
//   { kind: "eps" }                     — empty move, consumes nothing
//   { kind: "char", ch }                — one specific character
//   { kind: "any" }                     — any character except newline
//   { kind: "class", node }             — a character class (see parse.js)
//   { kind: "anchor", at: "start"|"end" } — a zero-width position assertion

import { classMatches } from "./parse.js";

class Builder {
  constructor() { this.states = []; }
  node() { const id = this.states.length; this.states.push({ id, out: [] }); return id; }
  edge(from, to, label) { this.states[from].out.push({ to, label }); }

  // Build a fragment for an AST node; return { start, end } state ids.
  frag(ast) {
    switch (ast.type) {
      case "empty": {
        const s = this.node();
        return { start: s, end: s };
      }
      case "char": {
        const s = this.node(), e = this.node();
        this.edge(s, e, { kind: "char", ch: ast.ch });
        return { start: s, end: e };
      }
      case "any": {
        const s = this.node(), e = this.node();
        this.edge(s, e, { kind: "any" });
        return { start: s, end: e };
      }
      case "class": {
        const s = this.node(), e = this.node();
        this.edge(s, e, { kind: "class", node: ast });
        return { start: s, end: e };
      }
      case "anchor": {
        const s = this.node(), e = this.node();
        this.edge(s, e, { kind: "anchor", at: ast.at });
        return { start: s, end: e };
      }
      case "concat": {
        let frag = this.frag(ast.items[0]);
        for (let i = 1; i < ast.items.length; i++) {
          const next = this.frag(ast.items[i]);
          this.edge(frag.end, next.start, { kind: "eps" });
          frag = { start: frag.start, end: next.end };
        }
        return frag;
      }
      case "alt": {
        const s = this.node(), e = this.node();
        for (const opt of ast.options) {
          const f = this.frag(opt);
          this.edge(s, f.start, { kind: "eps" });
          this.edge(f.end, e, { kind: "eps" });
        }
        return { start: s, end: e };
      }
      case "star": return this.loop(ast.node, true);
      case "plus": return this.loop(ast.node, false);
      case "opt": {
        const s = this.node(), e = this.node();
        const f = this.frag(ast.node);
        this.edge(s, f.start, { kind: "eps" });
        this.edge(f.end, e, { kind: "eps" });
        this.edge(s, e, { kind: "eps" });
        return { start: s, end: e };
      }
      case "repeat": return this.repeat(ast);
      default: throw new Error(`unknown AST node: ${ast.type}`);
    }
  }

  // star (skippable) / plus (at least once): a loop with an epsilon back-edge.
  loop(inner, skippable) {
    const s = this.node(), e = this.node();
    const f = this.frag(inner);
    this.edge(s, f.start, { kind: "eps" });
    this.edge(f.end, e, { kind: "eps" });
    this.edge(f.end, f.start, { kind: "eps" }); // repeat
    if (skippable) this.edge(s, e, { kind: "eps" });
    return { start: s, end: e };
  }

  // {m,n}: m required copies, then (n-m) optional, or a star when n is Infinity.
  repeat(ast) {
    const { node, min, max } = ast;
    const start = this.node();
    let cur = start;
    for (let i = 0; i < min; i++) {
      const f = this.frag(node);
      this.edge(cur, f.start, { kind: "eps" });
      cur = f.end;
    }
    const end = this.node();
    if (max === Infinity) {
      const star = this.loop(node, true);
      this.edge(cur, star.start, { kind: "eps" });
      this.edge(star.end, end, { kind: "eps" });
    } else {
      // chain of optionals, each able to skip straight to the end
      let c = cur;
      for (let i = min; i < max; i++) {
        const f = this.frag(node);
        this.edge(c, f.start, { kind: "eps" });
        this.edge(c, end, { kind: "eps" }); // skip the rest
        c = f.end;
      }
      this.edge(c, end, { kind: "eps" });
    }
    return { start, end };
  }
}

/** Compile an AST into an NFA: { states, start, accept }. */
export function compile(ast) {
  const b = new Builder();
  const { start, end } = b.frag(ast);
  b.states[end].accept = true;
  return { states: b.states, start, accept: end };
}

/** Does a transition label consume `ch` at this position? (eps/anchor are zero-width.) */
export function labelConsumes(label, ch) {
  switch (label.kind) {
    case "char": return ch === label.ch;
    case "any": return ch !== undefined && ch !== "\n";
    case "class": return classMatches(label.node, ch);
    default: return false; // eps, anchor consume nothing
  }
}
