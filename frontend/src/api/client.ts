export interface ErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface ErrorResponse {
  error: ErrorBody;
}

export interface HealthResponse {
  status: string;
  database: string;
  version: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isAbortError(err: unknown): boolean {
  return (
    err !== null &&
    typeof err === "object" &&
    "name" in err &&
    err.name === "AbortError"
  );
}

function isErrorResponse(value: unknown): value is ErrorResponse {
  if (value === null || typeof value !== "object" || !("error" in value)) {
    return false;
  }
  const body = (value as { error: unknown }).error;
  return (
    body !== null &&
    typeof body === "object" &&
    "code" in body &&
    typeof (body as { code: unknown }).code === "string" &&
    "message" in body &&
    typeof (body as { message: unknown }).message === "string"
  );
}

export async function apiFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  if (
    init?.body !== undefined &&
    !(init.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    const message =
      err instanceof Error ? err.message : "Network request failed";
    throw new ApiError(0, "NETWORK_ERROR", message);
  }

  if (!response.ok) {
    let parsed: unknown;
    try {
      const text = await response.text();
      parsed = text ? (JSON.parse(text) as unknown) : null;
    } catch {
      parsed = null;
    }

    if (isErrorResponse(parsed)) {
      throw new ApiError(
        response.status,
        parsed.error.code,
        parsed.error.message,
        parsed.error.details,
      );
    }

    const fallbackMessage = response.statusText
      ? `HTTP ${response.status} ${response.statusText}`
      : `HTTP ${response.status}`;
    throw new ApiError(response.status, "HTTP_ERROR", fallbackMessage);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(
      response.status,
      "INVALID_RESPONSE",
      "Invalid JSON response from server",
    );
  }
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiFetch<HealthResponse>("/api/v1/health", { signal });
}
