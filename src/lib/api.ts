const BASE = "/api/v1";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = "error", details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type Options = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function toError(response: Response): Promise<ApiError> {
  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
    detail?: string;
    details?: unknown;
  };
  if (response.status === 413) return new ApiError(413, "Fayl çox böyükdür. Ən çox 4 MB yükləyə bilərsiniz.", "too_large");
  // Startup failures carry the real cause (missing MONGODB_URI, unreachable
  // cluster); surface it instead of a vague "service not ready" notice.
  const message =
    data.code === "service_unavailable" && data.detail
      ? `${data.error ?? "Servis hazır deyil"} (${data.detail})`
      : (data.error ?? `Xəta baş verdi (${response.status})`);
  return new ApiError(response.status, message, data.code, data.details);
}

/** Reads are repeated once when a cold or restarting instance drops them. */
async function send(url: string, init: RequestInit): Promise<Response> {
  const retryable = init.method === "GET";
  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await fetch(url, init);
      if (!retryable || attempt > 0 || ![502, 503, 504].includes(response.status)) return response;
    } catch (error) {
      if (init.signal?.aborted) throw error;
      if (!retryable || attempt > 0) {
        throw new ApiError(0, "Serverlə əlaqə yoxdur. İnternet bağlantınızı yoxlayın.", "offline");
      }
    }
    await wait(700);
  }
}

async function request<T>(path: string, options: Options = {}): Promise<T> {
  const response = await send(`${BASE}${path}`, {
    method: options.method ?? "GET",
    headers: options.body === undefined ? undefined : { "content-type": "application/json" },
    body: options.formData ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    credentials: "include",
    signal: options.signal,
  });
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new CustomEvent("bv:unauthorized"));
    throw await toError(response);
  }
  const contentType = response.headers.get("content-type") ?? "";
  return (contentType.includes("application/json") ? await response.json() : await response.text()) as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
  post: <T>(path: string, body: unknown = {}) => request<T>(path, { method: "POST", body }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: "PUT", body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: "PATCH", body }),
  del: <T>(path: string, body?: unknown) => request<T>(path, { method: "DELETE", body }),
  upload: <T>(path: string, formData: FormData) => request<T>(path, { method: "POST", formData }),
};

/** Downloads a binary response (PDF, XML, DOCX) with the session cookie attached. */
export async function download(path: string, filename: string): Promise<void> {
  const response = await send(`${BASE}${path}`, { method: "GET", credentials: "include" });
  if (!response.ok) throw await toError(response);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
