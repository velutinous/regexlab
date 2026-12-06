import { test } from "node:test";
import assert from "node:assert/strict";
import { regex } from "../lib/match.js";

const full = (pat, s) => regex(pat).fullmatch(s);
const find = (pat, s) => regex(pat).search(s);
const has = (pat, s) => regex(pat).test(s);

test("literals and concatenation", () => {
  assert.ok(full("abc", "abc"));
  assert.ok(!full("abc", "abd"));
  assert.ok(!full("abc", "ab"));
});

test("alternation", () => {
  assert.ok(full("cat|dog", "cat"));
  assert.ok(full("cat|dog", "dog"));
  assert.ok(!full("cat|dog", "cow"));
  assert.ok(full("gr(a|e)y", "gray"));
  assert.ok(full("gr(a|e)y", "grey"));
});

test("star, plus, optional", () => {
  assert.ok(full("a*", ""));
  assert.ok(full("a*", "aaaa"));
  assert.ok(!full("a+", ""));
  assert.ok(full("a+", "aaa"));
  assert.ok(full("colou?r", "color"));
  assert.ok(full("colou?r", "colour"));
  assert.ok(!full("colou?r", "colouur"));
});

test("any and character classes", () => {
  assert.ok(full("a.c", "axc"));
  assert.ok(!full("a.c", "a\nc"));
  assert.ok(full("[a-z]+", "hello"));
  assert.ok(!full("[a-z]+", "Hello"));
  assert.ok(full("[^0-9]+", "abc"));
  assert.ok(!full("[^0-9]+", "ab3"));
});

test("escape classes \\d \\w \\s", () => {
  assert.ok(full("\\d+", "2026"));
  assert.ok(!full("\\d+", "20a6"));
  assert.ok(full("\\w+", "snake_case1"));
  assert.ok(full("a\\sb", "a b"));
  assert.ok(full("\\D+", "abc"));
});

test("bounded repetition {m}, {m,}, {m,n}", () => {
  assert.ok(full("a{3}", "aaa"));
  assert.ok(!full("a{3}", "aa"));
  assert.ok(full("a{2,4}", "aaa"));
  assert.ok(!full("a{2,4}", "a"));
  assert.ok(!full("a{2,4}", "aaaaa"));
  assert.ok(full("a{2,}", "aaaaaa"));
});

test("anchors ^ and $", () => {
  assert.ok(has("^abc", "abcdef"));
  assert.ok(!has("^abc", "zabc"));
  assert.ok(has("abc$", "zzabc"));
  assert.ok(!has("abc$", "abcz"));
  assert.ok(has("^\\d+$", "12345"));
  assert.ok(!has("^\\d+$", "123a5"));
});

test("search finds the leftmost-longest match", () => {
  assert.deepEqual(find("a+", "xxaaayy"), { index: 2, end: 5, match: "aaa" });
  assert.deepEqual(find("\\d+", "abc123def456"), { index: 3, end: 6, match: "123" });
  assert.equal(find("zzz", "abc"), null);
});

test("test() searches anywhere unless anchored", () => {
  assert.ok(has("cat", "the cat sat"));
  assert.ok(!has("cat", "the dog sat"));
  assert.ok(has("a(b|c)+d", "xxabccbdyy"));
});

test("a real-ish email-ish pattern", () => {
  const pat = "^[\\w.]+@[\\w]+\\.[a-z]+$";
  assert.ok(full(pat, "luca@example.com"));
  assert.ok(!full(pat, "luca@@example.com"));
  assert.ok(!full(pat, "luca@example"));
});

test("linear time on a pathological pattern (no catastrophic backtracking)", () => {
  // (a?){25}a{25} against 25 a's. A backtracking engine blows up here; the NFA
  // handles it in a flash. We just assert it returns quickly and correctly.
  const pat = "(a?){25}a{25}";
  const input = "a".repeat(25);
  const t0 = Date.now();
  const ok = regex(pat).fullmatch(input);
  const ms = Date.now() - t0;
  assert.ok(ok);
  assert.ok(ms < 500, `took ${ms}ms — expected linear-time speed`);
});

test("the classic ReDoS pattern (a+)+ stays fast", () => {
  // Against many a's with a non-matching tail, a backtracking engine can take
  // minutes; the NFA answers in milliseconds.
  const input = "a".repeat(40) + "!";
  const t0 = Date.now();
  const ok = regex("(a+)+c").test(input);
  const ms = Date.now() - t0;
  assert.equal(ok, false);
  assert.ok(ms < 200, `took ${ms}ms`);
});

test("empty pattern matches empty string", () => {
  assert.ok(full("", ""));
  assert.ok(has("", "anything"));
});

test("literal escaped metacharacters", () => {
  assert.ok(full("a\\.b", "a.b"));
  assert.ok(!full("a\\.b", "axb"));
  assert.ok(full("\\(\\)", "()"));
});

test("search reports index, end and match", () => {
  const m = regex("a(b|c)*d").search("xabccbdx");
  assert.deepEqual(m, { index: 1, end: 7, match: "abccbd" });
  // end is the exclusive end offset: slice(index, end) === match
  assert.equal("xabccbdx".slice(m.index, m.end), m.match);
  assert.equal(regex("zzz").search("abc"), null);
});

test("findAll returns every non-overlapping leftmost-longest match", () => {
  const ms = regex("a+").findAll("aa bbb aaa b a");
  assert.deepEqual(ms.map((m) => m.match), ["aa", "aaa", "a"]);
  assert.deepEqual(ms.map((m) => [m.index, m.end]), [[0, 2], [7, 10], [13, 14]]);
});

test("findAll makes progress on an empty match instead of looping", () => {
  // a* can match the empty string; findAll must advance, not spin forever
  const ms = regex("a*").findAll("baa");
  assert.deepEqual(ms.map((m) => m.match), ["", "aa", ""]);
  assert.deepEqual(regex("x*").findAll(""), [{ index: 0, end: 0, match: "" }]);
});
