import Ajv from "ajv";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface CriteriaChange {
  file: string;
  type: "add" | "modify" | "remove";
  field: string;
  current: unknown;
  proposed: unknown;
  reason: string;
  source: string;
  confidence: "high" | "medium" | "low";
}

export interface ClaudeAnalysisResult {
  changes: CriteriaChange[];
  summary: string;
  sources_checked: string[];
  no_changes_reason?: string;
}

const rootsByFile: Record<string, string[]> = {
  "sensitive_apis.yaml": ["sensitive_apis"],
  "risky_frameworks.yaml": ["risky_frameworks", "required_manifest_sdks"],
  "risk_scoring.yaml": ["risk_weights", "risk_thresholds"],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonemptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isAppleSource(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "developer.apple.com"
      && !url.username && !url.password && !url.port;
  } catch {
    return false;
  }
}

export function validateAnalysis(value: unknown): ClaudeAnalysisResult {
  if (!isRecord(value) || !Array.isArray(value.changes)
    || !nonemptyString(value.summary)
    || !Array.isArray(value.sources_checked) || !value.sources_checked.every(nonemptyString)
    || (value.no_changes_reason !== undefined && typeof value.no_changes_reason !== "string")) {
    throw new Error("Invalid Claude analysis: expected changes, summary, and sources_checked");
  }

  for (const change of value.changes) {
    if (!isRecord(change)
      || !nonemptyString(change.file) || !Object.hasOwn(rootsByFile, change.file)
      || typeof change.type !== "string" || !["add", "modify", "remove"].includes(change.type)
      || typeof change.confidence !== "string" || !["high", "medium", "low"].includes(change.confidence)
      || !nonemptyString(change.field) || !nonemptyString(change.reason)
      || !nonemptyString(change.source) || !isAppleSource(change.source)
      || change.current === undefined || change.proposed === undefined) {
      throw new Error("Invalid Claude change: expected a supported file, operation, confidence, values, and Apple source");
    }
    if (change.type === "remove") {
      throw new Error("Criteria removals require manual review");
    }

    const validPath = /^[A-Za-z_][A-Za-z0-9_]*(?:(?:\.[A-Za-z_][A-Za-z0-9_]*)|(?:\[(?:0|[1-9][0-9]*)\]))*$/;
    const segments = change.field.replace(/\[([0-9]+)\]/g, ".$1").split(".");
    if (!validPath.test(change.field)
      || !rootsByFile[change.file].includes(segments[0])
      || segments.some((segment) => ["__proto__", "prototype", "constructor"].includes(segment))) {
      throw new Error(`Invalid criteria path: ${change.file}:${change.field}`);
    }
  }

  return value as ClaudeAnalysisResult;
}

export function validateCriteria(criteria: Record<string, unknown>): void {
  const ajv = new Ajv({ allErrors: true, strict: false });
  for (const file of Object.keys(rootsByFile)) {
    const schemaFile = file.replace(/\.yaml$/, ".schema.json");
    const schema = JSON.parse(readFileSync(resolve(import.meta.dir, "..", "schemas", schemaFile), "utf8"));
    const validate = ajv.compile(schema);
    if (!validate(criteria[file])) {
      throw new Error(`Invalid ${file}: ${ajv.errorsText(validate.errors)}`);
    }
  }
}
