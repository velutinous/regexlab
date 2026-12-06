// Simulate the NFA against an input string by the set-of-states method: keep
// the set of all states the machine could be in, advance every one of them on
// each input character, and never backtrack. The work per character is bounded
// by the number of states, so matching is O(input × states) — linear in the
// input, with none of the exponential blow-up that backtracking engines hit on
// patterns like (a?){n}a{n}.
//
// Epsilon moves and zero-width anchors (^ $) are followed by closure at each
// position, so the position is known when an anchor is tested.

import { compile, labelConsumes } from "./nfa.js";
import { parse } from "./parse.js";

// Expand a set of state ids by following epsilon and satisfied-anchor edges.
function closure(states, seed, pos, len) {
  const set = new Set();
  const stack = [...seed];
  while (stack.length) {
    const id = stack.pop();
    if (set.has(id)) continue;
    set.add(id);
    for (const { to, label } of states[id].out) {
      if (label.kind === "eps") stack.push(to);
      else if (label.kind === "anchor") {
        if ((label.at === "start" && pos === 0) || (label.at === "end" && pos === len)) stack.push(to);
      }
    }
  }
  return set;
}

// Advance a state set by consuming one character.
function step(states, set, ch) {
  const next = new Set();
  for (const id of set) {
    for (const { to, label } of states[id].out) {
      if (label.kind !== "eps" && label.kind !== "anchor" && labelConsumes(label, ch)) next.add(to);
    }
  }
  return next;
}

/**
 * Does the whole input match the pattern (from start of NFA to accept,
 * consuming every character)?
 */
export function fullmatch(nfa, input) {
  let set = closure(nfa.states, [nfa.start], 0, input.length);
  for (let i = 0; i < input.length; i++) {
    set = step(nfa.states, set, input[i]);
    set = closure(nfa.states, set, i + 1, input.length);
    if (set.size === 0) return false;
  }
  return set.has(nfa.accept);
}

/**
 * Does the pattern match anywhere in the input? Single linear pass: the start
 * state is (re)seeded at every position, which is the NFA way of searching
 * without backtracking.
 */
export function test(nfa, input) {
  const len = input.length;
  let set = closure(nfa.states, [nfa.start], 0, len);
  if (set.has(nfa.accept)) return true;
  for (let i = 0; i < len; i++) {
    set = step(nfa.states, set, input[i]);
    // reseed the start so a match may begin at i+1 (unanchored search)
    const seeded = new Set(set);
    seeded.add(nfa.start);
    set = closure(nfa.states, seeded, i + 1, len);
    if (set.has(nfa.accept)) return true;
  }
  return false;
}

/**
 * Find the leftmost, longest match and return { index, match } or null.
 * Tries each start offset; at each, follows the machine to the furthest accept.
 */
export function search(nfa, input) {
  const len = input.length;
  for (let start = 0; start <= len; start++) {
    let set = closure(nfa.states, [nfa.start], start, len);
    let lastAccept = set.has(nfa.accept) ? start : -1;
    for (let i = start; i < len; i++) {
      set = step(nfa.states, set, input[i]);
      set = closure(nfa.states, set, i + 1, len);
      if (set.size === 0) break;
      if (set.has(nfa.accept)) lastAccept = i + 1;
    }
    if (lastAccept >= 0) return { index: start, match: input.slice(start, lastAccept) };
  }
  return null;
}

/**
 * A full trace for the fullmatch run, for the visualiser: the active state set
 * after closure at each position, and whether that run accepts.
 */
export function trace(nfa, input) {
  const steps = [];
  let set = closure(nfa.states, [nfa.start], 0, input.length);
  steps.push({ pos: 0, consumed: null, active: [...set] });
  let dead = false;
  for (let i = 0; i < input.length; i++) {
    set = step(nfa.states, set, input[i]);
    set = closure(nfa.states, set, i + 1, input.length);
    steps.push({ pos: i + 1, consumed: input[i], active: [...set] });
    if (set.size === 0) { dead = true; break; }
  }
  return { steps, accepted: !dead && set.has(nfa.accept) };
}

/** Compile a regex string into a reusable matcher. */
export function regex(src) {
  const ast = parse(src);
  const nfa = compile(ast);
  return {
    source: src,
    nfa,
    ast,
    fullmatch: (input) => fullmatch(nfa, input),
    test: (input) => test(nfa, input),
    search: (input) => search(nfa, input),
    trace: (input) => trace(nfa, input),
  };
}
