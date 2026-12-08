import { afterEach, expect, spyOn, test } from "bun:test";
import { applyChanges, createGitHubPR, scrapeAppleSources } from "./criteria-keeper";
import type { CriteriaChange } from "./criteria-validation";

let fetchSpy: ReturnType<typeof spyOn>;
afterEach(() => fetchSpy?.mockRestore());

function appleResponse(url: string) {
  return url.endsWith(".json")
    ? Response.json({ primaryContentSections: [{ type: "paragraph", inlineContent: [{ type: "text", text: "Apple privacy requirements" }] }] })
    : new Response("<main>Apple SDK requirements</main>");
}

test("missing authoritative Apple source aborts analysis instead of reporting an incomplete success", async () => {
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input).includes("required-reason-api") || String(input).includes("required_reason_api")
      ? new Response("Not found", { status: 404 }) : appleResponse(String(input)));
  await expect(scrapeAppleSources()).rejects.toThrow();
});

test("malformed Apple JSON aborts analysis", async () => {
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input).endsWith(".json") ? new Response("<html>Unavailable</html>") : appleResponse(String(input)));
  await expect(scrapeAppleSources()).rejects.toThrow();
});

test("empty Apple document aborts analysis", async () => {
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input).endsWith(".json") ? Response.json({ primaryContentSections: [] }) : appleResponse(String(input)));
  await expect(scrapeAppleSources()).rejects.toThrow();
});

test("complete Apple sources retain their text and provenance", async () => {
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async (input) => appleResponse(String(input)));
  const sources = await scrapeAppleSources();
  expect(sources).toContain("Apple privacy requirements");
  expect(sources).toContain("Apple SDK requirements");
  expect(sources).toContain("https://developer.apple.com/");
});

test("GitHub branch rejection stops publishing instead of reporting a successful PR", async () => {
  const previousToken = process.env.GH_TOKEN;
  const previousRepo = process.env.GITHUB_REPOSITORY;
  process.env.GH_TOKEN = "test-token";
  process.env.GITHUB_REPOSITORY = "example/criteria";
  let requestsAfterFailure = 0;
  let failed = false;
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (failed) requestsAfterFailure++;
    if (String(input).endsWith("/git/refs")) {
      failed = true;
      return Response.json({ message: "Resource not accessible" }, { status: 403 });
    }
    return Response.json({ object: { sha: "test-sha" }, sha: "test-blob", html_url: "https://github.com/example/criteria/pull/1" });
  });
  try {
    await expect(createGitHubPR("test-branch", "test", "test")).rejects.toThrow("403");
    expect(requestsAfterFailure).toBe(0);
  } finally {
    if (previousToken === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = previousToken;
    if (previousRepo === undefined) delete process.env.GITHUB_REPOSITORY; else process.env.GITHUB_REPOSITORY = previousRepo;
  }
});

const sdkChange: CriteriaChange = {
  file: "risky_frameworks.yaml", type: "add", field: "required_manifest_sdks[1]",
  current: null, proposed: "NewSDK", reason: "Apple added this SDK", confidence: "high",
  source: "https://developer.apple.com/support/third-party-SDK-requirements/",
};
const sdkCriteria = { "risky_frameworks.yaml": { required_manifest_sdks: ["ExistingSDK"] } };

test("adding an SDK appends without mutating original criteria", () => {
  expect(applyChanges([sdkChange], sdkCriteria)).toEqual({ "risky_frameworks.yaml": { required_manifest_sdks: ["ExistingSDK", "NewSDK"] } });
  expect(sdkCriteria["risky_frameworks.yaml"].required_manifest_sdks).toEqual(["ExistingSDK"]);
});

test("add cannot silently overwrite an existing SDK", () => {
  expect(() => applyChanges([{ ...sdkChange, field: "required_manifest_sdks[0]" }], sdkCriteria)).toThrow();
});

test("add cannot create holes in an SDK list", () => {
  expect(() => applyChanges([{ ...sdkChange, field: "required_manifest_sdks[3]" }], sdkCriteria)).toThrow();
});

test("modify must match the value the model reviewed", () => {
  expect(() => applyChanges([{ ...sdkChange, type: "modify", field: "required_manifest_sdks[0]", current: "DifferentSDK" }], sdkCriteria)).toThrow();
});

test("modify cannot create a missing field", () => {
  expect(() => applyChanges([{ ...sdkChange, type: "modify" }], sdkCriteria)).toThrow();
});
