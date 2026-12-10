import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { load } from "js-yaml";
import { validateAnalysis, validateCriteria } from "./criteria-validation";

const change = {
  file: "sensitive_apis.yaml",
  type: "add",
  field: "sensitive_apis.FileTimestamp.symbols[1]",
  current: null,
  proposed: "getattrlist",
  reason: "Apple documents this API.",
  source: "https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api",
  confidence: "high",
};

function analysis(overrides: Record<string, unknown> = {}) {
  return {
    changes: [{ ...change, ...overrides }],
    summary: "One documented API change.",
    sources_checked: [change.source],
  };
}

function currentCriteria(): Record<string, unknown> {
  return Object.fromEntries(
    ["sensitive_apis.yaml", "risky_frameworks.yaml", "risk_scoring.yaml"].map((file) => [
      file,
      load(readFileSync(resolve(import.meta.dir, "..", file), "utf8")),
    ])
  );
}

describe("validateAnalysis", () => {
  test("accepts documented additions and a no-change result", () => {
    const result = analysis();
    expect(validateAnalysis(result)).toEqual(result);
    expect(validateAnalysis({ ...result, changes: [], no_changes_reason: "No changes." }).changes).toEqual([]);
  });

  test.each([
    null,
    [],
    { summary: "Missing changes" },
    { ...analysis(), changes: "not an array" },
    { ...analysis(), summary: 42 },
    { ...analysis(), sources_checked: [42] },
    { ...analysis(), no_changes_reason: false },
    analysis({ confidence: "certain" }),
    analysis({ proposed: undefined }),
  ].map((value) => [value]))("rejects malformed analysis %#", (value) => {
    expect(() => validateAnalysis(value)).toThrow();
  });

  test.each([
    "__proto__.polluted",
    "sensitive_apis.__proto__.polluted",
    "sensitive_apis.constructor.prototype.polluted",
    "sensitive_apis.prototype.polluted",
    "sensitive_apis..FileTimestamp",
    "sensitive_apis.FileTimestamp.symbols[-1]",
    "sensitive_apis.FileTimestamp.symbols[1e9]",
    "sensitive_apis.FileTimestamp.symbols[01]",
    "",
    "risk_weights.no_main_manifest",
  ])("rejects unsafe or mismatched change path %s", (field) => {
    expect(() => validateAnalysis(analysis({ field }))).toThrow();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  test("rejects unknown files and removals requiring manual review", () => {
    expect(() => validateAnalysis(analysis({ file: "../../manifest.json" }))).toThrow();
    expect(() => validateAnalysis(analysis({ type: "remove", proposed: null }))).toThrow(/manual/i);
  });

  test.each([
    "http://developer.apple.com/documentation/example",
    "https://developer.apple.com.attacker.example/documentation/example",
    "https://example.com/claim",
    "https://developer.apple.com@attacker.example/claim",
    "https://user:password@developer.apple.com/documentation/example",
  ])("rejects a change without an official HTTPS Apple source %s", (source) => {
    expect(() => validateAnalysis(analysis({ source }))).toThrow();
  });
});

describe("validateCriteria", () => {
  test("accepts the existing three criteria files", () => {
    expect(() => validateCriteria(currentCriteria())).not.toThrow();
  });

  test("requires a timestamp signal rather than the presence of a document class", () => {
    const policy = currentCriteria()["sensitive_apis.yaml"] as {
      sensitive_apis: { FileTimestamp: { symbols: string[] } };
    };
    const { symbols } = policy.sensitive_apis.FileTimestamp;
    expect(symbols.some((symbol) => "_OBJC_CLASS_$_UIDocumentPickerViewController".includes(symbol))).toBe(false);
    expect(symbols).toContain("fileModificationDate");
  });

  test("detects a write-only use of UIDocument.fileModificationDate", () => {
    const policy = currentCriteria()["sensitive_apis.yaml"] as {
      sensitive_apis: { FileTimestamp: { symbols: string[] } };
    };
    const { symbols } = policy.sensitive_apis.FileTimestamp;
    expect(symbols.some((symbol) => "setFileModificationDate:".includes(symbol))).toBe(true);
  });

  test("rejects missing criteria before signing or publishing", () => {
    const criteria = currentCriteria();
    delete criteria["sensitive_apis.yaml"];
    expect(() => validateCriteria(criteria)).toThrow(/sensitive_apis/);
  });

  test("rejects a schema-invalid AI change", () => {
    const criteria = currentCriteria();
    (criteria["risky_frameworks.yaml"] as Record<string, unknown>).required_manifest_sdks = [];
    expect(() => validateCriteria(criteria)).toThrow(/risky_frameworks/);
  });

  test("rejects negative scoring weights", () => {
    const criteria = currentCriteria();
    const scoring = criteria["risk_scoring.yaml"] as { risk_weights: Record<string, number> };
    scoring.risk_weights.no_main_manifest = -10;
    expect(() => validateCriteria(criteria)).toThrow(/risk_scoring/);
  });
});
