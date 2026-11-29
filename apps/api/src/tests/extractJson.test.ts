import { describe, expect, it } from "vitest";
import { extractJson } from "../modules/aimock/llm";

describe("extractJson", () => {
  it("parses ordinary JSON, fenced JSON and JSON after a think block", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('```json\n{"a":[1,2]}\n```')).toEqual({ a: [1, 2] });
    expect(extractJson('<think>hmm {x}</think>{"ok":true}')).toEqual({ ok: true });
  });

  it("repairs a raw line break or tab inside a string, which models sometimes emit", () => {
    const raw = '{"summary":"line one' + String.fromCharCode(10) + 'line two' + String.fromCharCode(9) + 'tabbed","n":2}';
    expect(() => JSON.parse(raw)).toThrow();
    expect(extractJson(raw)).toEqual({ summary: "line one" + String.fromCharCode(10) + "line two" + String.fromCharCode(9) + "tabbed", n: 2 });
  });

  it("keeps escaped quotes and backslashes intact and still rejects real garbage", () => {
    const bs = String.fromCharCode(92);
    const raw = '{"q":"he said ' + bs + '"hi' + bs + '" and left' + String.fromCharCode(10) + 'ok"}';
    expect(extractJson(raw)).toEqual({ q: 'he said "hi" and left' + String.fromCharCode(10) + "ok" });
    expect(() => extractJson("not json at all")).toThrow();
  });

  it("takes the first complete object when the model adds a second one or a closing remark", () => {
    expect(extractJson('{"a":1} {"b":2}')).toEqual({ a: 1 });
    expect(extractJson('{"a":{"x":"}"},"n":2} Hope this helps {really}')).toEqual({ a: { x: "}" }, n: 2 });
  });
});
