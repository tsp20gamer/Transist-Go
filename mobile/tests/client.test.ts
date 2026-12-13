import { TransitGoClient, TransitGoApiError } from "../../shared/client";
const response = (body: unknown, status = 200) =>
  ({
    ok: status === 200,
    status,
    json: async () => body,
    headers: { get: () => null },
  }) as unknown as Response;
test("SDK calls versioned backend, rounds approximate location and encodes stop IDs", async () => {
  const transport = jest.fn(
    async (_url: RequestInfo | URL, _init?: RequestInit) =>
      response({ api_version: "1", mode: "schedule", stops: [] }),
  );
  const api = new TransitGoClient(
    "https://backend.test/api/v1",
    null,
    transport,
  );
  await api.nearby(17.456789, 78.456789);
  expect(transport.mock.calls[0][0]).toContain("lat=17.457&lon=78.457");
  await api.stop("a/b");
  expect(transport.mock.calls[1][0]).toContain("a%2Fb");
});
test("API major version and invalid JSON are rejected", async () => {
  await expect(
    new TransitGoClient(
      "https://backend.test/api/v1",
      null,
      async (_url: RequestInfo | URL, _init?: RequestInit) =>
        response({ api_version: "2" }),
    ).capabilities(),
  ).rejects.toThrow("Unsupported");
  await expect(
    new TransitGoClient("https://backend.test/api/v1", null, async () => ({
      ...response({}),
      json: async () => {
        throw Error("invalid JSON");
      },
    })).capabilities(),
  ).rejects.toThrow("invalid JSON");
});
test("public requests carry no credentials; safe structured API errors", async () => {
  const transport = jest.fn(
    async (_url: RequestInfo | URL, _init?: RequestInit) =>
      response(
        { error: { message: "Data unavailable", code: "unavailable" } },
        503,
      ),
  );
  const api = new TransitGoClient(
    "https://backend.test/api/v1",
    null,
    transport,
  );
  await expect(api.capabilities()).rejects.toBeInstanceOf(TransitGoApiError);
  expect(transport.mock.calls[0][1]?.headers).toEqual({});
});
test("obsolete and timed-out SDK requests are aborted", async () => {
  const transport: typeof fetch = async (_u, init) =>
    new Promise((_, reject) => {
      if (init?.signal?.aborted) reject(Error("aborted"));
      init?.signal?.addEventListener("abort", () => reject(Error("aborted")));
    });
  const c = new AbortController();
  const result = new TransitGoClient(
    "https://backend.test/api/v1",
    null,
    transport,
    20,
  ).capabilities(c.signal);
  c.abort();
  await expect(result).rejects.toThrow("aborted");
  await expect(
    new TransitGoClient(
      "https://backend.test/api/v1",
      null,
      transport,
      1,
    ).capabilities(),
  ).rejects.toThrow("aborted");
});
