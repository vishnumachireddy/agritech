// Supabase-compatible client translating queries to FastAPI + MongoDB backend with authenticated WebSocket support
import { API_BASE, WS_DB_EVENTS } from "@/config";
import { reportWsEvent } from "@/lib/monitoring";
const WS_BASE = WS_DB_EVENTS;

const getToken = () => {
  if (typeof window === "undefined") return null;
  const t = localStorage.getItem("agri_token") || localStorage.getItem("access_token");
  return t && t !== "null" && t !== "undefined" ? t : null;
};

const getHeaders = () => {
  const token = getToken();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

const notifyDatabaseChange = (table: string, eventType: string, data?: any) => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("supabase_db_change", { detail: { table, eventType, data } })
    );
  }
};

// WebSocket Client for Real-Time Event Synchronization
// - Connects only when authenticated
// - Sends JWT auth frame on open, tracks heartbeat RTT & reconnect telemetry
// - Cleanly pauses & closes on hidden tab so resume restores live heartbeat
class RealtimeWebSocketClient {
  ws: WebSocket | null = null;
  reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  pingInterval: ReturnType<typeof setInterval> | null = null;
  baseDelay = 10000;
  maxDelay = 120000;
  maxRetries = 5;
  retryCount = 0;
  manuallyClosed = false;
  lastPingSentAt: number | null = null;

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("agri_auth_changed", () => {
        if (getToken()) {
          this.retryCount = 0;
          this.manuallyClosed = false;
          this.disconnect();
          this.manuallyClosed = false;
          this.connect();
        } else {
          this.disconnect();
        }
      });
      window.addEventListener("online", () => {
        if (getToken() && !document.hidden) {
          this.retryCount = 0;
          this.connect();
        }
      });
      window.addEventListener("beforeunload", () => this.disconnect());
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          this.clearTimers();
          if (this.ws) {
            try {
              this.ws.onclose = null;
              this.ws.close();
            } catch {
              // Socket already closing
            }
            this.ws = null;
          }
        } else if (getToken() && !this.ws && this.retryCount < this.maxRetries) {
          this.manuallyClosed = false;
          this.connect();
        }
      });
    }
  }

  private clearTimers() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
  }

  disconnect() {
    this.manuallyClosed = true;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // Ignored during teardown
      }
      this.ws = null;
    }
  }

  private scheduleReconnect() {
    if (this.manuallyClosed || !getToken()) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (this.retryCount >= this.maxRetries) return;

    this.clearTimers();
    const exp = Math.min(this.baseDelay * Math.pow(2, this.retryCount), this.maxDelay);
    const jitter = Math.floor(Math.random() * 2500);
    this.retryCount += 1;
    reportWsEvent("client_reconnects");
    this.reconnectTimeout = setTimeout(() => {
      this.connect();
    }, exp + jitter);
  }

  connect() {
    if (typeof window === "undefined") return;
    const token = getToken();
    if (!token) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.manuallyClosed = false;
    try {
      this.ws = new WebSocket(WS_BASE);

      this.ws.onopen = () => {
        this.retryCount = 0;
        this.clearTimers();
        // Send authentication frame immediately so private table invalidations are scoped to user
        try {
          const activeToken = getToken();
          if (activeToken && this.ws?.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: "auth", token: activeToken }));
          }
        } catch {
          // Will re-auth on reconnect
        }
        this.pingInterval = setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            try {
              this.lastPingSentAt = performance.now();
              this.ws.send(JSON.stringify({ type: "ping", ts: Date.now() }));
            } catch {
              reportWsEvent("errors", undefined, "Failed to send WebSocket ping");
            }
          }
        }, 25000);
      };

      this.ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload?.type === "pong" && this.lastPingSentAt !== null) {
            const rtt = performance.now() - this.lastPingSentAt;
            this.lastPingSentAt = null;
            reportWsEvent("pings_received", rtt);
            return;
          }
          if (payload?.type === "auth_error") {
            reportWsEvent("auth_rejections", undefined, payload.message || "WebSocket auth rejected");
            return;
          }
          if (payload && payload.table) {
            notifyDatabaseChange(payload.table, payload.event || "UPDATE", payload.data);
          }
        } catch {
          reportWsEvent("errors", undefined, "Malformed WebSocket message received");
        }
      };

      this.ws.onclose = () => {
        this.ws = null;
        this.clearTimers();
        this.scheduleReconnect();
      };

      this.ws.onerror = () => {
        reportWsEvent("errors", undefined, "WebSocket transport error");
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.close();
        }
      };
    } catch {
      this.ws = null;
      reportWsEvent("errors", undefined, "WebSocket construction failed");
      this.scheduleReconnect();
    }
  }
}

const wsClient = new RealtimeWebSocketClient();
if (typeof window !== "undefined" && getToken()) {
  wsClient.connect();
}

class QueryBuilder {
  table: string;
  _query: any = {};
  _select: string = "*";
  _isSingle: boolean = false;
  _maybeSingle: boolean = false;
  _count: boolean = false;
  _method: string = "GET";
  _body: any = null;

  constructor(table: string) {
    this.table = table;
  }

  select(fields = "*", options?: { count?: string, head?: boolean }) {
    this._select = fields;
    if (options?.count) this._count = true;
    return this;
  }

  eq(column: string, value: any) {
    this._query[column] = value;
    return this;
  }

  in(column: string, values: any[]) {
    if (Array.isArray(values) && values.length > 0) {
      this._query[column] = values.join(",");
    }
    return this;
  }

  not(column: string, operator: string, value: any) {
    return this;
  }

  single() {
    this._isSingle = true;
    return this;
  }

  maybeSingle() {
    this._maybeSingle = true;
    return this;
  }

  order(column: string, options?: any) {
    this._query["order"] = column;
    return this;
  }
  
  limit(count: number) {
    this._query["limit"] = count;
    return this;
  }

  insert(data: any) {
    this._method = "POST";
    this._body = data;
    return this;
  }

  upsert(data: any, options?: any) {
    this._method = "UPSERT";
    this._body = data;
    (this as any)._upsertOptions = options;
    return this;
  }

  update(data: any) {
    this._method = "PUT";
    this._body = data;
    return this;
  }

  delete() {
    this._method = "DELETE";
    return this;
  }

  async _fetch(): Promise<{ data: any; error: { message: string; status?: number } | null }> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      if (this._method === "UPSERT") {
        const upsertOpts = (this as any)._upsertOptions;
        const conflictKey = upsertOpts?.onConflict || "order_id";
        const conflictVal = this._body && typeof this._body === "object" ? this._body[conflictKey] : undefined;
        if (conflictVal !== undefined) {
          try {
            const putRes = await fetch(`${API_BASE}/${this.table}?${conflictKey}=${encodeURIComponent(conflictVal)}`, {
              method: "PUT",
              headers: getHeaders(),
              body: JSON.stringify(this._body),
              signal: controller.signal
            });
            if (putRes.ok) {
              const putData = await putRes.json();
              if (Array.isArray(putData) && putData.length > 0) {
                clearTimeout(timeoutId);
                notifyDatabaseChange(this.table, "UPDATE", putData[0]);
                return { data: putData, error: null };
              }
            }
          } catch {
            // Proceed to POST insert fallback when PUT record lookup fails
          }
        }
        const postRes = await fetch(`${API_BASE}/${this.table}`, {
          method: "POST",
          headers: getHeaders(),
          body: JSON.stringify(this._body),
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!postRes.ok) {
          const errBody = await postRes.json().catch(() => null);
          return { data: null, error: { message: errBody?.detail || `HTTP ${postRes.status}`, status: postRes.status } };
        }
        const postData = await postRes.json();
        notifyDatabaseChange(this.table, "INSERT", postData);
        return { data: postData, error: null };
      }

      const url = new URL(`${API_BASE}/${this.table}`);
      if (Object.keys(this._query).length > 0) {
        url.search = new URLSearchParams(this._query).toString();
      }
      const res = await fetch(url.toString(), {
        method: this._method,
        headers: getHeaders(),
        body: this._body ? JSON.stringify(this._body) : undefined,
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        return { data: null, error: { message: errBody?.detail || `HTTP ${res.status}`, status: res.status } };
      }
      const data = await res.json();
      if (this._method !== "GET") {
        notifyDatabaseChange(this.table, this._method);
      }
      return { data, error: null };
    } catch (err: any) {
      clearTimeout(timeoutId);
      return { data: null, error: { message: err?.name === "AbortError" ? "Request timed out" : (err?.message || "Network error") } };
    }
  }

  async then(resolve: any, _reject?: any) {
    try {
      const result = await this._fetch();
      if (result.error) {
        resolve({
          data: this._method === "GET" && !this._isSingle && !this._maybeSingle ? [] : null,
          count: 0,
          error: result.error,
        });
        return;
      }
      let data = result.data;
      if (this._method === "GET") {
        if (this._count) {
          resolve({ count: Array.isArray(data) ? data.length : 0, data: null, error: null });
          return;
        }
        if (this._isSingle) {
          data = Array.isArray(data) && data.length > 0 ? data[0] : (Array.isArray(data) ? null : data);
        } else if (this._maybeSingle) {
          data = Array.isArray(data) ? (data.length > 0 ? data[0] : null) : data;
        }
        resolve({ data: data ?? (this._isSingle || this._maybeSingle ? null : []), error: null });
      } else {
        resolve({ data, error: null });
      }
    } catch (err: any) {
      resolve({ data: null, error: { message: err?.message || "Unexpected query error" } });
    }
  }
}

class SupabaseAuth {
  listeners: any[] = [];
  
  onAuthStateChange(callback: any) {
    this.listeners.push(callback);
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            this.listeners = this.listeners.filter((cb) => cb !== callback);
          },
        },
      },
    };
  }

  async getSession() {
    const token = getToken();
    const userStr = localStorage.getItem("agri_user") || localStorage.getItem("user");
    if (token && userStr) {
      try {
        return { data: { session: { user: JSON.parse(userStr) } }, error: null };
      } catch {
        return { data: { session: null }, error: { message: "Corrupted stored session" } };
      }
    }
    return { data: { session: null }, error: null };
  }

  async signInWithPassword({ email, password }: any) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error("Invalid credentials");
      const data = await res.json();
      localStorage.setItem("access_token", data.token);
      localStorage.setItem("agri_token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));
      localStorage.setItem("agri_user", JSON.stringify(data.user));
      window.dispatchEvent(new Event("agri_auth_changed"));
      this.listeners.forEach(cb => cb("SIGNED_IN", { user: data.user }));
      return { data, error: null };
    } catch (err: any) {
      clearTimeout(timer);
      return { data: null, error: err };
    }
  }

  async signUp({ email, password, options }: any) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(`${API_BASE}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          email, 
          password, 
          full_name: options?.data?.full_name || "",
          role: options?.data?.role || "farmer"
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error("Registration failed");
      const data = await res.json();
      localStorage.setItem("access_token", data.token);
      localStorage.setItem("agri_token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));
      localStorage.setItem("agri_user", JSON.stringify(data.user));
      window.dispatchEvent(new Event("agri_auth_changed"));
      this.listeners.forEach(cb => cb("SIGNED_IN", { user: data.user }));
      return { data, error: null };
    } catch (err: any) {
      clearTimeout(timer);
      return { data: null, error: err };
    }
  }

  async signOut() {
    localStorage.removeItem("access_token");
    localStorage.removeItem("agri_token");
    localStorage.removeItem("user");
    localStorage.removeItem("agri_user");
    window.dispatchEvent(new Event("agri_auth_changed"));
    this.listeners.forEach(cb => cb("SIGNED_OUT", null));
    return { error: null };
  }
}

interface SubscriptionHandler {
  event: string;
  filter: any;
  callback: (payload: any) => void;
}

class RealtimeChannel {
  name: string;
  handlers: SubscriptionHandler[] = [];
  listener: any = null;

  constructor(name: string) {
    this.name = name;
  }

  on(event: string, filter: any, callback: (payload: any) => void) {
    if (typeof callback === "function") {
      this.handlers.push({ event, filter, callback });
    }
    return this;
  }

  subscribe() {
    this.listener = (e: CustomEvent) => {
      const detail = e.detail;
      if (!detail) return;

      this.handlers.forEach(({ event, filter, callback }) => {
        // Table filter check
        if (filter?.table && filter.table !== detail.table) {
          return;
        }

        // Event filter check
        if (event && event !== "*" && event !== "postgres_changes") {
          if (filter?.event && filter.event !== "*" && filter.event !== detail.eventType) {
            return;
          }
        } else if (filter?.event && filter.event !== "*" && filter.event !== detail.eventType) {
          return;
        }

        // Optional eq filter check (e.g. user_id=eq.abc123)
        if (typeof filter?.filter === "string" && filter.filter.includes("=eq.") && detail.data && typeof detail.data === "object") {
          const [col, expected] = filter.filter.split("=eq.");
          if (col in detail.data && String(detail.data[col]) !== String(expected)) {
            return;
          }
        }

        const payload = {
          schema: "public",
          table: detail.table,
          commit_timestamp: new Date().toISOString(),
          eventType: detail.eventType,
          new: detail.data || {},
          old: {}
        };

        try {
          callback(payload);
        } catch (err) {
          console.error(`[RealtimeChannel:${this.name}] callback error:`, err);
        }
      });
    };

    if (typeof window !== "undefined") {
      window.addEventListener("supabase_db_change", this.listener as EventListener);
    }
    return this;
  }

  unsubscribe() {
    if (typeof window !== "undefined" && this.listener) {
      window.removeEventListener("supabase_db_change", this.listener as EventListener);
      this.listener = null;
    }
  }
}

export const supabase = {
  auth: new SupabaseAuth(),
  from: (table: string) => new QueryBuilder(table),
  rpc: async (func: string, params?: any) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${API_BASE}/rpc/${func}`, {
        method: "POST",
        headers: getHeaders(),
        body: params ? JSON.stringify(params) : undefined,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        return { data: null, error: { message: `RPC ${func} failed (HTTP ${res.status})` } };
      }
      const data = await res.json();
      return { data, error: null };
    } catch (err: any) {
      clearTimeout(timer);
      return { data: null, error: { message: err?.message || "RPC network error" } };
    }
  },
  functions: {
    invoke: async (funcName: string, options?: any) => {
      // Direct call to Supabase Edge Function strictly for Crop Scanner
      if (funcName === "crop-disease-scan") {
        try {
          const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "https://njpapswbdnvbtxituwfa.supabase.co";
          const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || "";
          const targetUrl = `${supabaseUrl}/functions/v1/crop-disease-scan`;

          const headers: Record<string, string> = {
            "Content-Type": "application/json",
          };
          if (publishableKey) {
            headers["apikey"] = publishableKey;
            headers["Authorization"] = `Bearer ${publishableKey}`;
          }

          const res = await fetch(targetUrl, {
            method: "POST",
            headers,
            body: options?.body ? JSON.stringify(options.body) : undefined,
          });

          if (!res.ok) {
            console.warn(`Supabase Edge Function 'crop-disease-scan' returned status ${res.status}. Falling back to local AI engine.`);
            // Fallback to local FastAPI AI engine
            const localRes = await fetch(`${API_BASE}/crop-disease-scan`, {
              method: "POST",
              headers: getHeaders(),
              body: options?.body ? JSON.stringify(options.body) : undefined,
            });
            if (localRes.ok) {
              const localData = await localRes.json();
              return { data: localData, error: null };
            }
            const errText = await res.text();
            let errMsg = `Edge function returned status ${res.status}`;
            try {
              const parsed = JSON.parse(errText);
              if (parsed.error) errMsg = typeof parsed.error === "string" ? parsed.error : JSON.stringify(parsed.error);
            } catch {}
            return { data: null, error: new Error(errMsg) };
          }

          const data = await res.json();
          return { data, error: null };
        } catch (err: any) {
          console.warn("Supabase Edge Function request error, falling back to local AI engine:", err);
          try {
            const localRes = await fetch(`${API_BASE}/crop-disease-scan`, {
              method: "POST",
              headers: getHeaders(),
              body: options?.body ? JSON.stringify(options.body) : undefined,
            });
            if (localRes.ok) {
              const localData = await localRes.json();
              return { data: localData, error: null };
            }
          } catch (localErr) {}
          return { data: null, error: err };
        }
      }

      // Keep existing FastAPI behavior for all other functions
      try {
        const res = await fetch(`${API_BASE}/${funcName}`, {
          method: "POST",
          headers: getHeaders(),
          body: options?.body ? JSON.stringify(options.body) : undefined
        });
        const data = await res.json();
        return { data, error: null };
      } catch (err: any) {
        return { data: null, error: err };
      }
    }
  },
  storage: {
    from: (bucket: string) => ({
      upload: async (path: string, file: any) => ({ data: { path }, error: null }),
      getPublicUrl: (path: string) => ({ data: { publicUrl: `https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=500&auto=format&fit=crop&q=60` } })
    })
  },
  channel: (name: string) => new RealtimeChannel(name),
  removeChannel: (channel: any) => {
    if (channel && typeof channel.unsubscribe === "function") {
      channel.unsubscribe();
    }
  }
};