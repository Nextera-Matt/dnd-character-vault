function failureMessage(status: number, data: unknown): string {
  const raw =
    data && typeof data === "object" && "error" in data && typeof data.error === "string" ? data.error : "";
  if (status === 413 || /<\s*html/i.test(raw) || raw.includes("Request Entity Too Large")) {
    return "That upload is too large for the server to accept.";
  }
  return raw || `Request failed (${status})`;
}

export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, message: string, body: unknown = null) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export async function api<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers = new Headers(opts.headers);
  if (opts.body && !(opts.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(path, { ...opts, headers, credentials: "same-origin" });
  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    throw new ApiError(res.status, failureMessage(res.status, data), data);
  }
  return data as T;
}

export function utcStamp(value: string): Date {
  return new Date(value.endsWith("Z") ? value : `${value}Z`);
}
