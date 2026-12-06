# regexlab

A regular-expression engine **built from scratch** — it parses a pattern into an abstract syntax tree, compiles it to a [Thompson NFA](https://en.wikipedia.org/wiki/Thompson%27s_construction), and matches by simulating that automaton directly. The simulation tracks a *set* of states as it reads the input once, so matching is **linear in the length of the input** — no backtracking, and no catastrophic blow-up on the patterns that hang other engines.

Zero dependencies. Runs on Node ≥ 20 and, because the core touches no Node APIs, unchanged in the browser.

## Try it

**[Watch a regex run as a state machine →](https://velutinous.github.io/regexlab/demo/)**

The live demo compiles your pattern to an NFA and steps through the match one character at a time, highlighting the active states — the exact `lib/` code, running in your browser. Load the `(a+)+c` sample and step through it to see why it can't blow up.

## Why this exists

Most regex engines (including JavaScript's built-in `RegExp`) match by **backtracking**. On an "evil" pattern like `(a+)+c` against a string of `a`s that ends without a `c`, backtracking explores exponentially many ways to split the input and appears to hang — this is the basis of [ReDoS](https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS) denial-of-service attacks.

A Thompson NFA simulation never backtracks. It keeps the set of all states the automaton could be in and advances them one character at a time, so its work is bounded by *input length × pattern size*, not by how the input splits.

Matching `(a+)+c` against a string of `a`s that never ends in `c` (measured on Node 22, backtracking vs. NFA simulation):

```
input       JavaScript RegExp      regexlab
28 a's      ~2 seconds             < 1 ms
40 a's      does not finish *      < 1 ms   (0.6 ms measured)
```

\* Native backtracking roughly quadruples for every two extra `a`s, so by 40 it runs for hours; regexlab's work grows linearly and stays sub-millisecond.

## How it works

```
pattern ──parse──▶ AST ──compile──▶ Thompson NFA ──simulate──▶ match
        lib/parse.js      lib/nfa.js              lib/match.js
```

- **`lib/parse.js`** — a recursive-descent parser: `alternation → concat → repeat → atom`. Produces AST nodes for literals, `.`, alternation `|`, groups `()`, quantifiers `* + ? {m,n}`, anchors `^ $`, character classes `[a-z] [^…]`, and escapes `\d \w \s`.
- **`lib/nfa.js`** — Thompson's construction: each AST node becomes a small NFA fragment wired together with ε-transitions. `{m,n}` is expanded by repetition.
- **`lib/match.js`** — the simulation: ε-closure (following empty transitions and satisfied anchors), one step per input character, and `test` / `search` / `fullmatch`. Because each character advances the whole state set once, the search is linear.

## Command line

```
npx github:velutinous/regexlab test    "<pattern>" "<string>"   # match anywhere? exit 0 / 1
npx github:velutinous/regexlab match   "<pattern>" "<string>"   # print the leftmost-longest match
npx github:velutinous/regexlab findall "<pattern>" "<string>"   # print every non-overlapping match
npx github:velutinous/regexlab grep    "<pattern>" <file>       # print lines that match
npx github:velutinous/regexlab explain "<pattern>"              # show the AST and NFA state count
npx github:velutinous/regexlab bench   "<pattern>" "<string>"   # time one match and show the NFA size
```

```console
$ regexlab match "a(b|c)*d" "xabccbdx"
{"index":1,"end":7,"match":"abccbd"}

$ regexlab findall "a+" "aa bbb aaa b a"
{"index":0,"end":2,"match":"aa"}
{"index":7,"end":10,"match":"aaa"}
{"index":13,"end":14,"match":"a"}

$ regexlab bench "(a+)+c" "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"   # 40 a's — returns instantly
pattern   (a+)+c
input     40 chars
NFA       8 states
result    no match
time      0.3 ms
```

## Library

```js
import { regex } from "regexlab";

const re = regex("a(b|c)*d");
re.test("xabccbdx");    // true   — matches anywhere
re.search("xabccbdx");  // { index: 1, end: 7, match: "abccbd" }  — leftmost-longest
re.findAll("ab cd ab"); // [ {index,end,match}, … ]  — every non-overlapping match
re.fullmatch("abccbd"); // true   — must match the whole string
re.trace("abccbd");     // per-step active state sets (used by the visualiser)
```

Lower-level pieces are exported too: `parse` (pattern → AST), `compile` (AST → NFA), and the simulation primitives.

## Supported syntax

| | |
|---|---|
| Literals | `a` `b` `0` … |
| Any character | `.` |
| Alternation | `a\|b` |
| Groups | `(…)` |
| Quantifiers | `*` `+` `?` `{m}` `{m,}` `{m,n}` |
| Anchors | `^` `$` |
| Character classes | `[a-z]` `[^0-9]` |
| Shorthand classes | `\d` `\w` `\s` |

## What it is not

- **Not a drop-in `RegExp` replacement.** No capture-group extraction, no backreferences (backreferences can't be matched by a finite automaton at all), no lookahead/lookbehind, no Unicode property classes, and no lazy quantifiers yet.
- **Not the fastest engine around.** It's built to be *clear and linear-time*, not to beat a production engine's constant factors. The point is the algorithm, implemented honestly.
- **Leftmost-longest**, like POSIX — not the leftmost-*first* semantics some backtracking engines use.

## Tests

```
node --test
```

Every public behaviour is covered, including the pathological cases: `(a?){25}a{25}` and `(a+)+c` both complete in milliseconds, where a backtracking engine would not.

## License

MIT © Luca
