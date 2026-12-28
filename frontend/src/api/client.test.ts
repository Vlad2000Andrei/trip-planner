import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch, getHealth } from "./client";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("apiFetch", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("returns parsed JSON on 200 and omits Content-Type on GET", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));

    const data = await apiFetch<{ ok: boolean }>("/api/v1/test");

    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/test");
    const headers = new Headers(init?.headers);
    expect(headers.get("Accept")).toBe("application/json");
    expect(headers.has("Content-Type")).toBe(false);
  });

  it("merges custom headers and sets Content-Type for JSON body", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: "1" }, 201));

    await apiFetch("/api/v1/items", {
      method: "POST",
      headers: { "X-Custom": "abc" },
      body: JSON.stringify({ name: "Kyoto" }),
    });

    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headers.get("Accept")).toBe("application/json");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.get("X-Custom")).toBe("abc");
  });

  it("does not override Content-Type when sending FormData", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    const form = new FormData();
    form.append("file", "data");

    await apiFetch("/api/v1/upload", { method: "POST", body: form });

    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headers.has("Content-Type")).toBe(false);
  });

  it("returns undefined on 204 No Content", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const result = await apiFetch<void>("/api/v1/items/1", { method: "DELETE" });
    expect(result).toBeUndefined();
  });

  it("converts unified JSON error envelopes into typed ApiError", async () => {
    const details = { affected_days: ["2026-06-05"] };
    fetchMock.mockResolvedValue(
      jsonResponse(
        { error: { code: "DAY_HAS_STOPS", message: "Cannot shrink trip dates", details } },
        409,
      ),
    );

    const err = await apiFetch("/api/v1/trips/1", { method: "PATCH", body: "{}" }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 409,
      code: "DAY_HAS_STOPS",
      message: "Cannot shrink trip dates",
      details,
    });
  });

  it("converts non-JSON error responses into fallback ApiError", async () => {
    fetchMock.mockResolvedValue(
      new Response("<html>Bad Gateway</html>", {
        status: 502,
        statusText: "Bad Gateway",
        headers: { "Content-Type": "text/html" },
      }),
    );

    await expect(apiFetch("/api/v1/health")).rejects.toMatchObject({
      name: "ApiError",
      status: 502,
      code: "HTTP_ERROR",
      message: "HTTP 502 Bad Gateway",
    });
  });

  it("throws ApiError INVALID_RESPONSE when 200 body is malformed JSON", async () => {
    fetchMock.mockResolvedValue(
      new Response("not-json", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(apiFetch("/api/v1/health")).rejects.toMatchObject({
      name: "ApiError",
      status: 200,
      code: "INVALID_RESPONSE",
    });
  });

  it("converts network failures into ApiError with NETWORK_ERROR", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(apiFetch("/api/v1/health")).rejects.toMatchObject({
      name: "ApiError",
      status: 0,
      code: "NETWORK_ERROR",
    });
  });

  it("rethrows AbortError untouched instead of wrapping as NETWORK_ERROR", async () => {
    const abortError = new DOMException("The operation was aborted.", "AbortError");
    fetchMock.mockRejectedValue(abortError);

    let caught: unknown;
    try {
      await apiFetch("/api/v1/health");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBe(abortError);
    expect(caught).not.toBeInstanceOf(ApiError);
  });
});

describe("getHealth", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("requests /api/v1/health with optional AbortSignal", async () => {
    const payload = { status: "ok", database: "ok", version: "0.1.0" };
    fetchMock.mockResolvedValue(jsonResponse(payload));
    const controller = new AbortController();

    const result = await getHealth(controller.signal);

    expect(result).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/health",
      expect.objectContaining({ signal: controller.signal }),
    );
  });
});
