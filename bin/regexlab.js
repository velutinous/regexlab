#!/usr/bin/env node
// regexlab — a regular-expression engine built from scratch, on the command line.
//
//   regexlab test   "<pattern>" "<string>"    does the pattern match anywhere? (exit 0/1)
//   regexlab match  "<pattern>" "<string>"    print the leftmost-longest match
//   regexlab findall "<pattern>" "<string>"   print every non-overlapping match
//   regexlab grep   "<pattern>" <file>        print matching lines (like grep)
//   regexlab explain "<pattern>"              show the parsed AST and NFA size
//   regexlab bench  "<pattern>" "<string>"    time one match and show the NFA size
//
// It compiles the pattern to an NFA and simulates it in linear time — no
// backtracking, so patterns that make other engines hang return instantly.

import { readFileSync } from "node:fs";
import { regex } from "../lib/match.js";

const HELP = `regexlab — a from-scratch regex engine

Usage:
  regexlab test    "<pattern>" "<string>"   match anywhere? exit 0 if yes, 1 if no
  regexlab match   "<pattern>" "<string>"   print the leftmost-longest match
  regexlab findall "<pattern>" "<string>"   print every non-overlapping match
  regexlab grep    "<pattern>" <file>       print lines that match
  regexlab explain "<pattern>"              show the AST and NFA state count
  regexlab bench   "<pattern>" "<string>"   time one match and show the NFA size

Supports: literals, . alternation | groups () quantifiers * + ? {m,n}
anchors ^ $ classes [a-z] [^..] escapes \\d \\w \\s. Linear-time, no backtracking.`;

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === "-h" || cmd === "--help") { console.log(HELP); process.exit(cmd ? 0 : 2); }

  let re;
  const build = (pat) => {
    try { return regex(pat); }
    catch (err) { console.error(`pattern error: ${err.message}`); process.exit(2); }
  };

  if (cmd === "test") {
    re = build(rest[0]);
    const ok = re.test(rest[1] ?? "");
    console.log(ok ? "match" : "no match");
    process.exit(ok ? 0 : 1);
  }
  if (cmd === "match") {
    re = build(rest[0]);
    const m = re.search(rest[1] ?? "");
    if (!m) { console.log("no match"); process.exit(1); }
    console.log(JSON.stringify(m));
    return;
  }
  if (cmd === "grep") {
    re = build(rest[0]);
    const file = rest[1];
    if (!file) { console.error("a file is required"); process.exit(2); }
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    let any = false;
    for (const line of lines) if (re.test(line)) { console.log(line); any = true; }
    process.exit(any ? 0 : 1);
  }
  if (cmd === "findall") {
    re = build(rest[0]);
    const matches = re.findAll(rest[1] ?? "");
    for (const m of matches) console.log(JSON.stringify(m));
    process.exit(matches.length ? 0 : 1);
  }
  if (cmd === "explain") {
    re = build(rest[0]);
    console.log(JSON.stringify(re.ast, null, 2));
    console.log(`\nNFA: ${re.nfa.states.length} states, start ${re.nfa.start}, accept ${re.nfa.accept}`);
    return;
  }
  if (cmd === "bench") {
    re = build(rest[0]);
    const input = rest[1] ?? "";
    const t0 = process.hrtime.bigint();
    const matched = re.test(input);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    console.log(`pattern   ${re.source}`);
    console.log(`input     ${input.length} chars`);
    console.log(`NFA       ${re.nfa.states.length} states`);
    console.log(`result    ${matched ? "match" : "no match"}`);
    console.log(`time      ${ms.toFixed(3)} ms`);
    return;
  }

  console.error(`unknown command: ${cmd}`);
  console.log(HELP);
  process.exit(2);
}

main();
