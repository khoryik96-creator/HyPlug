import { describe, expect, it, vi } from "vitest";

import { api, ApiError, throwFor, UnclearError, unwrap } from "./client";

describe("a read", () => {
  // From the review of 1.254.15: every GET threw there, also a client's
  // shortlist link and a candidate's booking page.
  it("goes out in a browser without AbortSignal.any (Safari and iOS before 17.4)", async () => {
    const any = Object.getOwnPropertyDescriptor(AbortSignal, "any");
    expect(any).toBeDefined();
    Reflect.deleteProperty(AbortSignal, "any");
    try {
      expect("any" in AbortSignal).toBe(false);
      const fetched = vi.fn<(request: Request) => Promise<Response>>(() => Promise.resolve(Response.json({ name: "Dana Lim" })));
      const mine = new AbortController();
      expect(unwrap(await api.GET("/v1/me", { baseUrl: "http://localhost", fetch: fetched, signal: mine.signal }))).toEqual({ name: "Dana Lim" });
      mine.abort();
      expect(fetched.mock.calls[0]?.[0].signal.aborted).toBe(true); // its own signal still stops it
    } finally {
      Object.defineProperty(AbortSignal, "any", any ?? {});
    }
  });
});

describe("unwrap", () => {
  it("returns the data, accepts a 204 with none (a delete), and throws the API's errors", () => {
    expect(unwrap({ data: { id: "x" }, response: new Response(null, { status: 200 }) })).toEqual({ id: "x" });
    expect(unwrap({ response: new Response(null, { status: 204 }) })).toBeUndefined();
    expect(() => unwrap({ error: { error: { code: "NOT_FOUND", message: "That document does not exist.", requestId: "req_1" } }, response: new Response(null, { status: 404 }) }))
      .toThrow(ApiError);
    expect(() => unwrap({ response: new Response(null, { status: 500 }) })).toThrow("Unexpected response 500");
  });

  // Sign-in said "Unexpected response 502" while the API was away.
  it("says in plain words that HyPlug is away when only the web server answers", () => {
    for (const status of [502, 503]) {
      const gateway = () => unwrap({ error: "<html>Bad Gateway</html>", response: new Response(null, { status }) });
      expect(gateway).toThrow("HyPlug is not answering right now. It usually comes back within a minute.");
      expect(gateway).toThrow(UnclearError);
    }
    const said = { error: { code: "SERVICE_UNAVAILABLE", message: "The AI provider is busy.", requestId: "req_1" } };
    expect(() => unwrap({ error: said, response: new Response(null, { status: 503 }) })).toThrow("The AI provider is busy.");
  });
});

describe("throwFor", () => {
  it("throws the API's error, or what the status says when the body is not the API's (a proxy's page)", async () => {
    const api = new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: "That document does not exist.", requestId: "req_1" } }), { status: 404 });
    await expect(throwFor(api)).rejects.toThrow(ApiError);
    await expect(throwFor(new Response("<html>Too large</html>", { status: 413 }))).rejects.toThrow("The file is too large to upload.");
    await expect(throwFor(new Response("<html>Bad gateway</html>", { status: 502 }))).rejects.toThrow("HyPlug is not answering right now.");
    await expect(throwFor(new Response("<html>Gateway timeout</html>", { status: 504 }))).rejects.toThrow("The server answered 504");
  });
});
