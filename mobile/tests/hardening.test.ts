/** Synthetic build/network fixtures. Not an APK, native map render or Android performance result. */
import { TransitGoClient } from "../../shared/client";
import { staticRequest } from "../src/services/api";
import { cacheStatic, clearLocal } from "../src/storage/store";
import { retry } from "../src/logic/policy";
const {
  hardenGradle,
  pinDistribution,
} = require("../scripts/gradle-policy.cjs");
beforeEach(() => clearLocal());
test("release shrinking and signing controls survive an idempotent prebuild transform", () => {
  const gradle =
    "release {\n signingConfig signingConfigs.debug\n def enableShrinkResources = true\n}\n";
  const transformed = hardenGradle(gradle);
  expect(transformed).toContain(
    "findProperty('transitgo.devRelease') == 'true'",
  );
  expect(transformed).toContain("TRANSITGO_DEVELOPMENT_SIGNING");
  expect(hardenGradle(transformed)).toBe(transformed);
  expect(() => hardenGradle("release { invalid }")).toThrow();
});
test("distribution checksum is pinned to the actual declared Gradle release", () => {
  const text =
    "distributionUrl=https\\://services.gradle.org/distributions/gradle-9.4.1-bin.zip\n";
  const pinned = pinDistribution(text);
  expect(pinned).toContain(
    "2ab2958f2a1e51120c326cad6f385153bb11ee93b3c216c5fccebfdfbb7ec6cb",
  );
  expect(pinDistribution(pinned)).toBe(pinned);
  expect(() => pinDistribution("gradle-unknown.zip")).toThrow();
});
test("API incompatibility cannot be concealed by a previously cached schedule", async () => {
  await cacheStatic("stop:fixture", {
    stop: { stop_id: "fixture", stop_name: "Synthetic" },
  });
  const transport: typeof fetch = async () =>
    ({ ok: true, json: async () => ({ api_version: "2" }) }) as Response;
  const api = new TransitGoClient(
    "https://fixture.invalid/api/v1",
    null,
    transport,
  );
  await expect(
    staticRequest("stop:fixture", () => api.stop("fixture")),
  ).rejects.toMatchObject({ code: "incompatible_api" });
  expect(retry(0, { code: "incompatible_api" })).toBe(false);
});
test("invalid protocol payload does not poison or silently reuse static cache", async () => {
  await cacheStatic("stop:fixture", { stop: { stop_id: "fixture" } });
  const transport: typeof fetch = async () =>
    ({ ok: true, json: async () => null }) as Response;
  await expect(
    staticRequest("stop:fixture", () =>
      new TransitGoClient(
        "https://fixture.invalid/api/v1",
        null,
        transport,
      ).stop("fixture"),
    ),
  ).rejects.toMatchObject({ code: "invalid_response" });
  expect(retry(0, { code: "invalid_response" })).toBe(false);
});
test("safe error survives a non-JSON or null proxy outage body", async () => {
  const transport: typeof fetch = async () =>
    ({
      ok: false,
      status: 503,
      json: async () => null,
      headers: { get: () => null },
    }) as unknown as Response;
  await expect(
    new TransitGoClient(
      "https://fixture.invalid/api/v1",
      null,
      transport,
    ).capabilities(),
  ).rejects.toMatchObject({ status: 503, code: "request_failed" });
});

test("opt-in timing records only bounded local milestones, never private arguments", () => {
  const { recorder } = require("../src/performance/marks");
  let now = 100;
  const sink = jest.fn();
  const record = recorder(true, () => now, sink);
  now = 150;
  record("shell_committed");
  now = 999;
  record("shell_committed");
  record({ private_location: "never log" } as never);
  expect(sink).toHaveBeenCalledTimes(1);
  expect(sink).toHaveBeenCalledWith({
    event: "shell_committed",
    js_elapsed_ms: 50,
  });
  recorder(false, () => now, sink)("transport_response");
  expect(sink).toHaveBeenCalledTimes(1);
});

test("a timeout while reading the response body remains cancellation, not a protocol mismatch", async () => {
  const transport: typeof fetch = async (_u, init) =>
    ({
      ok: true,
      json: () =>
        new Promise((_, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(
              Object.assign(Error("body cancelled"), { name: "AbortError" }),
            ),
          ),
        ),
    }) as Response;
  await expect(
    new TransitGoClient(
      "https://fixture.invalid/api/v1",
      null,
      transport,
      1,
    ).capabilities(),
  ).rejects.toMatchObject({ name: "AbortError" });
});
