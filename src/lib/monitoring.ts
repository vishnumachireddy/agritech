/**
 * AgroSmart AI — Frontend Continuous Monitoring & Safe Resilience Client
 *
 * Captures:
 * 1. Global JS exceptions & unhandled promise rejections
 * 2. React ErrorBoundary & React Query cache errors
 * 3. Fetch HTTP failures, timeouts, CORS & network drops
 * 4. WebSocket connection, heartbeat RTT, reconnect & error telemetry
 * 5. Navigation & paint Web Vitals
 * 6. Auth session expiration signals (401 on authenticated requests)
 *
 * Safety & Privacy:
 * - Client-side PII scrubbing (emails, phones, JWTs, API keys, passwords)
 * - Deduplication + batching + circuit breaker (never causes console storms)
 * - Safe automatic retry ONLY for idempotent GET/HEAD requests on transient
 *   502/503/504 or network failure (max 1 retry with jittered backoff).
 *   Mutating verbs (POST/PUT/PATCH/DELETE) are NEVER retried automatically.
 */

import { BACKEND_URL } from "@/config";

export type TelemetryKind =
  | "error"
  | "unhandledrejection"
  | "react_error"
  | "network"
  | "cors"
  | "ws"
  | "performance"
  | "session_expired";

export interface TelemetryEvent {
  kind: TelemetryKind;
  message: string;
  stack?: string;
  route?: string;
  module?: string;
  severity?: "critical" | "high" | "medium" | "low";
  request_id?: string;
  metadata?: Record<string, unknown>;
}

const INGEST_ENDPOINT = `${BACKEND_URL}/api/monitoring/ingest/frontend`;
const EMAIL_RE = /[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+/g;
const JWT_RE = /\beyJ[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}\b/g;
const BEARER_RE = /bearer\s+[a-zA-Z0-9\-_.~+/]+=*/gi;
const PHONE_RE = /(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)/g;
const KEY_RE = /\b(?:gsk|xkeysib|xsmtpsib|sk|pk)_[a-zA-Z0-9_-]{12,}\b/g;

const MAX_QUEUE = 40;
const FLUSH_INTERVAL_MS = 4000;
const DEDUPE_WINDOW_MS = 10000;

let initialized = false;
let nativeFetch: typeof window.fetch | null = null;
let queue: TelemetryEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let consecutiveFlushFailures = 0;
let circuitOpenUntil = 0;
const recentFingerprints = new Map<string, number>();

export function scrubPII(input: string, maxLen = 800): string {
  if (!input) return "";
  const cleaned = String(input)
    .replace(BEARER_RE, "Bearer [REDACTED]")
    .replace(JWT_RE, "[REDACTED_JWT]")
    .replace(KEY_RE, "[REDACTED_KEY]")
    .replace(EMAIL_RE, "[REDACTED_EMAIL]")
    .replace(PHONE_RE, "[REDACTED_PHONE]");
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}...[truncated]` : cleaned;
}

export function inferModule(route: string): string {
  const r = (route || "").toLowerCase();
  if (r.includes("/admin/monitoring")) return "monitoring";
  if (r.includes("/auth")) return "auth";
  if (r.includes("/spray-booking") || r.includes("/drone")) return "drone_booking";
  if (r.includes("/weather")) return "weather";
  if (r.includes("/crop-scanner")) return "crop_scanner";
  if (r.includes("/crop-guidance")) return "crop_guidance";
  if (r.includes("/irrigation")) return "irrigation";
  if (r.includes("/fertilizer")) return "ai_chat";
  if (r.includes("/bulk")) return "bulk_orders";
  if (r.includes("/orders")) return "orders";
  if (r.includes("/market")) return "marketplace";
  if (r.includes("/demand")) return "demand_supply";
  if (r.includes("/govt-schemes")) return "govt_schemes";
  if (r.includes("/profile")) return "profiles";
  if (r.includes("/traceability")) return "traceability";
  return "general";
}

function currentRoute(): string {
  return typeof window !== "undefined" ? window.location.pathname : "/";
}

function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const t = localStorage.getItem("agri_token") || localStorage.getItem("access_token");
    if (!t || t === "null" || t === "undefined") return null;
    return t;
  } catch {
    return null;
  }
}

function isEnabled(): boolean {
  if (typeof window === "undefined") return false;
  return import.meta.env.VITE_MONITORING_ENABLED !== "false";
}

function shouldDedupe(event: TelemetryEvent): boolean {
  if (event.kind === "performance" || event.kind === "ws") return false;
  const fp = `${event.kind}|${event.module || ""}|${event.message.slice(0, 140)}`;
  const now = Date.now();
  const prev = recentFingerprints.get(fp);
  if (prev && now - prev < DEDUPE_WINDOW_MS) {
    return true;
  }
  recentFingerprints.set(fp, now);
  if (recentFingerprints.size > 200) {
    const cutoff = now - DEDUPE_WINDOW_MS;
    for (const [k, v] of recentFingerprints.entries()) {
      if (v < cutoff) recentFingerprints.delete(k);
    }
  }
  return false;
}

export function reportTelemetry(raw: TelemetryEvent): void {
  if (!isEnabled()) return;
  const route = raw.route || currentRoute();
  const event: TelemetryEvent = {
    kind: raw.kind,
    message: scrubPII(raw.message, 900),
    stack: raw.stack ? scrubPII(raw.stack, 3000) : "",
    route,
    module: raw.module || inferModule(route),
    severity: raw.severity || "high",
    request_id: raw.request_id,
    metadata: raw.metadata || {},
  };

  if (shouldDedupe(event)) return;
  if (queue.length >= MAX_QUEUE) {
    queue.shift();
  }
  queue.push(event);
  scheduleFlush();
}

export function captureException(
  error: unknown,
  context?: { kind?: TelemetryKind; module?: string; stack?: string; severity?: TelemetryEvent["severity"]; metadata?: Record<string, unknown> }
): void {
  const errObj = error instanceof Error ? error : new Error(String(error ?? "Unknown error"));
  reportTelemetry({
    kind: context?.kind || "error",
    message: errObj.message || errObj.name || "Unhandled exception",
    stack: context?.stack || errObj.stack || "",
    module: context?.module,
    severity: context?.severity || "high",
    metadata: context?.metadata,
  });
}

export function reportWsEvent(event: string, rttMs?: number, detail?: string): void {
  reportTelemetry({
    kind: "ws",
    message: detail || `ws:${event}`,
    module: "websocket",
    severity: event === "errors" ? "medium" : "low",
    metadata: {
      event,
      ...(typeof rttMs === "number" ? { rtt_ms: Math.round(rttMs) } : {}),
    },
  });
}

function scheduleFlush(): void {
  if (flushTimer || typeof window === "undefined") return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushTelemetry();
  }, FLUSH_INTERVAL_MS);
}

export async function flushTelemetry(useBeacon = false): Promise<void> {
  if (queue.length === 0) return;
  if (Date.now() < circuitOpenUntil) {
    return;
  }

  const batch = queue.splice(0, 20);
  const body = JSON.stringify({ events: batch });

  if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    try {
      const blob = new Blob([body], { type: "application/json" });
      navigator.sendBeacon(INGEST_ENDPOINT, blob);
      return;
    } catch {
      // Fall through to keepalive fetch
    }
  }

  const sender = nativeFetch || (typeof window !== "undefined" ? window.fetch.bind(window) : null);
  if (!sender) return;

  try {
    const token = getAuthToken();
    const res = await sender(INGEST_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body,
      keepalive: true,
    });
    if (res.ok) {
      consecutiveFlushFailures = 0;
    } else if (res.status === 429 || res.status >= 500) {
      consecutiveFlushFailures += 1;
      if (consecutiveFlushFailures >= 3) {
        circuitOpenUntil = Date.now() + 60_000;
      }
    }
  } catch {
    consecutiveFlushFailures += 1;
    if (consecutiveFlushFailures >= 2) {
      circuitOpenUntil = Date.now() + 60_000;
    }
  }
}

export function shouldRetryRequest(method: string, status: number | null, attempt: number): boolean {
  if (attempt >= 1) return false;
  const upper = (method || "GET").toUpperCase();
  if (upper !== "GET" && upper !== "HEAD") return false;
  if (status === null) return true; // transient network drop
  return status === 502 || status === 503 || status === 504;
}

function isMonitoringUrl(url: string): boolean {
  return url.includes("/api/monitoring/ingest/frontend");
}

function installFetchInterceptor(): void {
  if (typeof window === "undefined" || typeof window.fetch !== "function") return;
  nativeFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();

    if (isMonitoringUrl(url)) {
      return nativeFetch!(input, init);
    }

    const start = performance.now();
    const isBackendCall = url.startsWith(BACKEND_URL) || url.includes("/api/");

    const doAttempt = async (attempt: number): Promise<Response> => {
      try {
        const res = await nativeFetch!(input, init);
        const durationMs = Math.round(performance.now() - start);
        const reqId = res.headers.get("X-Request-ID") || undefined;

        if (isBackendCall && shouldRetryRequest(method, res.status, attempt)) {
          await new Promise((r) => setTimeout(r, 250 + Math.floor(Math.random() * 200)));
          return doAttempt(attempt + 1);
        }

        if (isBackendCall && !res.ok) {
          // Dispatch global session expiry signal on 401 when a token was present
          const hadAuth = Boolean(getAuthToken()) && !url.includes("/api/auth/login") && !url.includes("/api/auth/register");
          if (res.status === 401 && hadAuth) {
            window.dispatchEvent(new CustomEvent("agri_session_expired", { detail: { url, requestId: reqId } }));
            reportTelemetry({
              kind: "session_expired",
              message: `401 session expired on ${method} ${safePath(url)}`,
              severity: "low",
              request_id: reqId,
              metadata: { method, path: safePath(url), status: res.status },
            });
          } else if (res.status >= 500) {
            reportTelemetry({
              kind: "network",
              message: `HTTP ${res.status} on ${method} ${safePath(url)}`,
              severity: "high",
              request_id: reqId,
              metadata: { method, path: safePath(url), status: res.status, duration_ms: durationMs },
            });
          }
        }
        return res;
      } catch (err: unknown) {
        const errObj = err instanceof Error ? err : new Error(String(err));
        const isAbort = errObj.name === "AbortError";

        if (isBackendCall && !isAbort && shouldRetryRequest(method, null, attempt)) {
          await new Promise((r) => setTimeout(r, 300 + Math.floor(Math.random() * 200)));
          return doAttempt(attempt + 1);
        }

        if (isBackendCall) {
          const isCorsOrNetwork = errObj instanceof TypeError;
          reportTelemetry({
            kind: isCorsOrNetwork ? "cors" : "network",
            message: `${isAbort ? "Request timeout" : "Network/CORS failure"} on ${method} ${safePath(url)}: ${errObj.message}`,
            severity: isAbort ? "medium" : "high",
            metadata: { method, path: safePath(url), aborted: isAbort },
          });
        }
        throw err;
      }
    };

    return doAttempt(0);
  };
}

function safePath(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, typeof window !== "undefined" ? window.location.origin : "http://localhost");
    return parsed.pathname;
  } catch {
    return rawUrl.split("?")[0].slice(0, 120);
  }
}

function collectWebVitals(): void {
  if (typeof window === "undefined" || typeof performance === "undefined") return;
  setTimeout(() => {
    try {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      const fcpEntry = performance.getEntriesByName("first-contentful-paint")[0] as PerformanceEntry | undefined;
      if (nav) {
        reportTelemetry({
          kind: "performance",
          message: "navigation_timing",
          severity: "low",
          metadata: {
            ttfb_ms: Math.round(Math.max(0, nav.responseStart - nav.requestStart)),
            dom_ready_ms: Math.round(Math.max(0, nav.domContentLoadedEventEnd - nav.startTime)),
            load_ms: Math.round(Math.max(0, nav.loadEventEnd - nav.startTime)),
            fcp_ms: fcpEntry ? Math.round(fcpEntry.startTime) : null,
          },
        });
      }
    } catch {
      // Ignored on unsupported browsers/test environments
    }
  }, 1500);
}

/**
 * Shared resilient API fetch wrapper with explicit timeout, auth header,
 * and strict JSON/HTTP error handling.
 */
export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit & { timeoutMs?: number; requireAuth?: boolean } = {}
): Promise<T> {
  const { timeoutMs = 10000, requireAuth = false, headers, ...rest } = options;
  const token = getAuthToken();
  if (requireAuth && !token) {
    throw new Error("Please log in to continue.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const mergedHeaders = new Headers(headers || {});
    if (token && !mergedHeaders.has("Authorization")) {
      mergedHeaders.set("Authorization", `Bearer ${token}`);
    }
    if (rest.body && !mergedHeaders.has("Content-Type") && !(rest.body instanceof FormData)) {
      mergedHeaders.set("Content-Type", "application/json");
    }

    const res = await fetch(url, {
      ...rest,
      headers: mergedHeaders,
      signal: rest.signal || controller.signal,
    });
    clearTimeout(timer);

    const contentType = res.headers.get("content-type") || "";
    const isJson = contentType.includes("application/json");
    const payload = isJson ? await res.json().catch(() => null) : await res.text().catch(() => "");

    if (!res.ok) {
      const msg =
        (payload && typeof payload === "object" && ("detail" in payload ? String((payload as { detail?: unknown }).detail) : "")) ||
        `Request failed (HTTP ${res.status})`;
      throw new Error(msg);
    }
    return payload as T;
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Request timed out. Please try again.");
    }
    throw err;
  }
}

export function initMonitoring(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  if (!isEnabled()) return;

  installFetchInterceptor();

  window.addEventListener("error", (event) => {
    reportTelemetry({
      kind: "error",
      message: event.message || "Window runtime error",
      stack: event.error?.stack || `${event.filename || ""}:${event.lineno || 0}:${event.colno || 0}`,
      severity: "critical",
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason ?? "Unhandled promise rejection");
    const stack = reason instanceof Error ? reason.stack || "" : "";
    reportTelemetry({
      kind: "unhandledrejection",
      message: msg,
      stack,
      severity: "high",
    });
  });

  window.addEventListener("pagehide", () => {
    void flushTelemetry(true);
  });

  collectWebVitals();
}

export function __resetMonitoringForTests(): void {
  queue = [];
  recentFingerprints.clear();
  consecutiveFlushFailures = 0;
  circuitOpenUntil = 0;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}
