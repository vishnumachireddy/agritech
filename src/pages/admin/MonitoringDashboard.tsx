import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  RefreshCw,
  ShieldAlert,
  Wifi,
  Cpu,
  Terminal,
  GitBranch,
  Play,
  LogOut,
  Sun,
  Moon,
  Clock,
  Check,
  X,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { API_BASE } from "@/config";
import { apiFetch } from "@/lib/monitoring";
import { useAuth } from "@/hooks/useAuth";
import { useTheme } from "@/hooks/useTheme";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";

interface Incident {
  id: string;
  fingerprint: string;
  source: string;
  category: string;
  module: string;
  affected_modules: string[];
  severity: "critical" | "high" | "medium" | "low";
  status: string;
  investigation_status: string;
  title: string;
  last_message: string;
  stack?: string;
  route?: string;
  count: number;
  first_seen: string;
  last_seen: string;
  sample_request_ids: string[];
  affected_user_count: number;
  root_cause?: string | null;
  proposed_fix?: string | null;
  latest_report_id?: string | null;
}

interface HealingReport {
  id: string;
  incident_id: string;
  timestamp: string;
  module: string;
  severity: string;
  analysis_engine: string;
  status: string;
  approval_status: string;
  root_cause: string;
  proposed_fix: string;
  risk_level: string;
  affected_files: string[];
  recent_git_changes?: string;
  safe_auto_action: string;
  auto_action_result: string;
  branch_name?: string | null;
  branch_note?: string;
  test_plan: string;
}

interface TestRun {
  id: string;
  suite: string;
  runner: string;
  environment: string;
  passed: number;
  failed: number;
  skipped: number;
  duration_ms: number;
  timestamp: string;
  summary: string;
  checks?: Array<{ name: string; module: string; status: string; duration_ms: number; detail: string }>;
}

interface OverviewResponse {
  timestamp: string;
  overall_status: "healthy" | "degraded" | "critical";
  uptime_seconds: number;
  runtime: {
    started_at: string;
    python_version: string;
    environment: string;
    memory_mb: number | null;
    sentry_configured: boolean;
    otlp_configured: boolean;
  };
  summary: {
    total_requests: number;
    errors_4xx: number;
    errors_5xx: number;
    error_rate_pct: number;
    slow_requests: number;
    frontend_errors: number;
    browser_network_failures: number;
    cors_failures: number;
    validation_errors: number;
    latency_p50_ms: number;
    latency_p95_ms: number;
    latency_p99_ms: number;
    open_incidents: number;
    critical_open: number;
    recurring_incidents: number;
    resolved_incidents: number;
    ai_success_rate_pct: number;
    ai_total_calls: number;
    recent_tests_passed: number;
    recent_tests_failed: number;
  };
  components: {
    database: {
      status: string;
      last_ping_ms: number | null;
      last_ping_at: string | null;
      last_recovery_at: string | null;
      query_count: number;
      query_failures: number;
      offline_events: number;
    };
    websocket: {
      active_connections: number;
      authenticated_connections: number;
      total_connects: number;
      total_disconnects: number;
      auth_rejections: number;
      origin_rejections: number;
      messages_sent: number;
      messages_received: number;
      pings_received: number;
      client_reconnects: number;
      errors: number;
      avg_heartbeat_rtt_ms: number;
    };
    cache: {
      is_connected?: boolean;
      hits?: number;
      misses?: number;
      hit_ratio_pct?: number;
      errors?: number;
      circuit_open?: boolean;
    };
    ai: {
      groq_configured: boolean;
      models: Array<{
        provider: string;
        model: string;
        calls: number;
        errors: number;
        fallbacks: number;
        malformed_responses: number;
        avg_latency_ms: number;
        last_error: string | null;
      }>;
    };
  };
  auth: Record<string, number>;
  modules: Array<{ module: string; requests: number; errors: number; reads: number; writes: number }>;
  top_routes: Array<{ route: string; count: number; errors: number; avg_ms: number; max_ms: number; last_status: number }>;
  status_codes: Record<string, number>;
  timeline: Array<{ bucket: string; requests: number; errors: number; frontend_errors: number; ai_errors: number; avg_latency_ms: number }>;
  frontend_perf: Array<{ timestamp: string; route: string; ttfb_ms: number | null; dom_ready_ms: number | null; load_ms: number | null; fcp_ms: number | null }>;
  incidents: Incident[];
  alerts: Array<{ id: string; timestamp: string; incident_id: string; severity: string; module: string; title: string; root_cause: string; proposed_fix: string; channels: string[] }>;
  deployments: Array<{ id: string; version: string; environment: string; status: string; notes: string; timestamp: string; python_version: string }>;
  test_runs: TestRun[];
  healing_reports: HealingReport[];
}

function formatTime(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${Math.floor(sec % 60)}s`;
}

const statusTone = (status: string) => {
  if (status === "healthy" || status === "passed" || status === "resolved" || status === "approved_for_pr") {
    return "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20";
  }
  if (status === "critical" || status === "failed" || status === "rejected") {
    return "text-red-700 dark:text-red-400 bg-red-500/10 border-red-500/20";
  }
  return "text-amber-700 dark:text-amber-400 bg-amber-500/10 border-amber-500/20";
};

const severityTone = (severity: string) => {
  if (severity === "critical") return "text-red-700 dark:text-red-400";
  if (severity === "high") return "text-amber-700 dark:text-amber-400";
  return "text-muted-foreground";
};

export default function MonitoringDashboard() {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [data, setData] = useState<OverviewResponse | null>(null);
  const [policy, setPolicy] = useState<{ allowed_auto_actions: string[]; forbidden_actions: string[]; requires_human_approval: string[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runningCheck, setRunningCheck] = useState(false);
  const [investigatingId, setInvestigatingId] = useState<string | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
  const [severityFilter, setSeverityFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [overview, reportsPayload] = await Promise.all([
        apiFetch<OverviewResponse>(`${API_BASE}/monitoring/overview`, { requireAuth: true }),
        apiFetch<{ reports: HealingReport[]; policy: { allowed_auto_actions: string[]; forbidden_actions: string[]; requires_human_approval: string[] } }>(
          `${API_BASE}/monitoring/self-healing/reports`,
          { requireAuth: true }
        ),
      ]);
      setData(overview);
      setPolicy(reportsPayload.policy);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load monitoring telemetry.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const timer = setInterval(() => void loadData(false), 30000);
    return () => clearInterval(timer);
  }, [loadData]);

  const handleSyntheticCheck = async () => {
    setRunningCheck(true);
    try {
      const res = await apiFetch<{ success: boolean; test_run: TestRun }>(`${API_BASE}/monitoring/synthetic-check`, {
        method: "POST",
        requireAuth: true,
      });
      toast.success(`Synthetic check completed: ${res.test_run.summary}`);
      await loadData(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Synthetic check failed.");
    } finally {
      setRunningCheck(false);
    }
  };

  const handleInvestigate = async (incidentId: string) => {
    setInvestigatingId(incidentId);
    try {
      await apiFetch(`${API_BASE}/monitoring/self-healing/investigate/${incidentId}`, {
        method: "POST",
        requireAuth: true,
        body: JSON.stringify({ create_branch: false }),
      });
      toast.success("Investigation report generated and logged for review.");
      await loadData(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Investigation failed.");
    } finally {
      setInvestigatingId(null);
    }
  };

  const handleIncidentStatus = async (incidentId: string, status: "acknowledged" | "resolved") => {
    try {
      await apiFetch(`${API_BASE}/monitoring/incidents/${incidentId}`, {
        method: "PATCH",
        requireAuth: true,
        body: JSON.stringify({ status }),
      });
      toast.success(`Incident marked as ${status}.`);
      setSelectedIncident(null);
      await loadData(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update incident.");
    }
  };

  const handleReviewReport = async (reportId: string, decision: "approved" | "rejected") => {
    try {
      await apiFetch(`${API_BASE}/monitoring/self-healing/reports/${reportId}`, {
        method: "PATCH",
        requireAuth: true,
        body: JSON.stringify({ decision }),
      });
      toast.success(`Self-healing report ${decision}.`);
      await loadData(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Review update failed.");
    }
  };

  const filteredIncidents = useMemo(() => {
    if (!data) return [];
    return data.incidents.filter((inc) => {
      if (severityFilter !== "all" && inc.severity !== severityFilter) return false;
      if (sourceFilter !== "all" && inc.source !== sourceFilter) return false;
      return true;
    });
  }, [data, severityFilter, sourceFilter]);

  const frontendIncidents = useMemo(
    () => (data ? data.incidents.filter((i) => i.source === "frontend") : []),
    [data]
  );

  const testTotals = useMemo(() => {
    if (!data?.test_runs.length) return { passRate: null as number | null, total: 0 };
    const passed = data.summary.recent_tests_passed;
    const failed = data.summary.recent_tests_failed;
    const total = passed + failed;
    return { passRate: total > 0 ? Math.round((passed / total) * 100) : null, total };
  }, [data]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="h-14 border-b border-border bg-card sticky top-0 z-20 px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-7 h-7 rounded-md bg-primary text-primary-foreground flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold truncate">AgroSmart AI Monitoring</h1>
              {data && (
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${statusTone(data.overall_status)}`}>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      data.overall_status === "healthy"
                        ? "bg-emerald-600 dark:bg-emerald-400"
                        : data.overall_status === "critical"
                        ? "bg-red-600 dark:bg-red-400"
                        : "bg-amber-600 dark:bg-amber-400"
                    }`}
                  />
                  {data.overall_status}
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground truncate">
              {data ? `${data.runtime.environment} · uptime ${formatUptime(data.uptime_seconds)}` : "Connecting to telemetry"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={handleSyntheticCheck}
            disabled={runningCheck}
            className="h-8 gap-1.5 text-xs"
          >
            <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span className="hidden sm:inline">{runningCheck ? "Running..." : "Synthetic check"}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            aria-label="Refresh monitoring data"
            className="h-8 w-8 p-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} strokeWidth={1.5} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="h-8 w-8 p-0"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" strokeWidth={1.5} /> : <Moon className="w-4 h-4" strokeWidth={1.5} />}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await signOut();
              navigate("/auth/login");
            }}
            aria-label="Sign out"
            className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-destructive"
          >
            <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </div>
      </header>

      <main className="max-w-[1480px] mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
        {loading ? (
          <div className="py-20 text-center text-sm text-muted-foreground">Loading telemetry snapshot...</div>
        ) : error ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-destructive">Unable to load monitoring telemetry</p>
              <p className="text-xs text-muted-foreground">{error}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void loadData(true)}>
              Retry
            </Button>
          </div>
        ) : data ? (
          <>
            {/* Compact numbers-only KPI row */}
            <section aria-label="Key health metrics" className="grid grid-cols-2 lg:grid-cols-6 gap-4">
              <StatCell label="Requests" value={data.summary.total_requests.toLocaleString()} meta={`${data.summary.slow_requests} slow (>1.5s)`} />
              <StatCell label="Error rate" value={`${data.summary.error_rate_pct}%`} meta={`${data.summary.errors_5xx} server 5xx`} />
              <StatCell label="p95 latency" value={`${data.summary.latency_p95_ms} ms`} meta={`p50 ${data.summary.latency_p50_ms} ms`} />
              <StatCell label="Open incidents" value={String(data.summary.open_incidents)} meta={`${data.summary.critical_open} critical · ${data.summary.recurring_incidents} recurring`} />
              <StatCell label="AI success" value={`${data.summary.ai_success_rate_pct}%`} meta={`${data.summary.ai_total_calls} calls`} />
              <StatCell
                label="Test pass rate"
                value={testTotals.passRate !== null ? `${testTotals.passRate}%` : "No runs"}
                meta={testTotals.total > 0 ? `${data.summary.recent_tests_passed} passed / ${data.summary.recent_tests_failed} failed` : "Run synthetic check"}
              />
            </section>

            {/* Primary chart + component health strip */}
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 rounded-xl border border-border bg-card p-5">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-sm font-medium">Traffic and error timeline</h2>
                    <p className="text-xs text-muted-foreground">Per-minute HTTP requests and backend or frontend errors</p>
                  </div>
                  <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                    Updated {formatTime(data.timestamp)}
                  </span>
                </div>
                <div className="h-[260px] w-full">
                  {data.timeline.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={data.timeline}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                        <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={36} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "hsl(var(--card))",
                            borderColor: "hsl(var(--border))",
                            borderRadius: "8px",
                            fontSize: "12px",
                          }}
                        />
                        <Area type="monotone" dataKey="requests" stroke="hsl(var(--primary))" fill="hsl(var(--primary) / 0.12)" strokeWidth={1.75} name="Requests" />
                        <Area type="monotone" dataKey="errors" stroke="hsl(var(--destructive))" fill="hsl(var(--destructive) / 0.12)" strokeWidth={1.75} name="5xx Errors" />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                      No request buckets recorded yet
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-5 flex flex-col justify-between gap-4">
                <div>
                  <h2 className="text-sm font-medium mb-1">Subsystem health</h2>
                  <p className="text-xs text-muted-foreground mb-4">Live dependencies and runtime status</p>
                  <div className="space-y-3">
                    <SubsystemRow
                      icon={<Database className="w-4 h-4" strokeWidth={1.5} />}
                      label="MongoDB"
                      status={data.components.database.status}
                      meta={data.components.database.last_ping_ms !== null ? `${data.components.database.last_ping_ms} ms ping` : "Fallback active"}
                    />
                    <SubsystemRow
                      icon={<Wifi className="w-4 h-4" strokeWidth={1.5} />}
                      label="WebSocket hub"
                      status={data.components.websocket.errors > 10 ? "degraded" : "healthy"}
                      meta={`${data.components.websocket.active_connections} active · ${data.components.websocket.authenticated_connections} auth`}
                    />
                    <SubsystemRow
                      icon={<Activity className="w-4 h-4" strokeWidth={1.5} />}
                      label="Redis cache"
                      status={data.components.cache.is_connected ? "healthy" : "degraded"}
                      meta={data.components.cache.is_connected ? `${data.components.cache.hit_ratio_pct ?? 0}% hit rate` : "Passthrough mode"}
                    />
                    <SubsystemRow
                      icon={<Cpu className="w-4 h-4" strokeWidth={1.5} />}
                      label="Groq AI service"
                      status={data.components.ai.groq_configured ? "healthy" : "degraded"}
                      meta={data.components.ai.groq_configured ? "Key configured" : "Unconfigured (503 honest fallback)"}
                    />
                    <SubsystemRow
                      icon={<ShieldAlert className="w-4 h-4" strokeWidth={1.5} />}
                      label="CORS & network"
                      status={data.summary.cors_failures > 0 ? "degraded" : "healthy"}
                      meta={`${data.summary.cors_failures} CORS · ${data.summary.browser_network_failures} browser`}
                    />
                  </div>
                </div>
                <div className="pt-3 border-t border-border text-[11px] text-muted-foreground flex items-center justify-between font-mono tabular-nums">
                  <span>Python {data.runtime.python_version}</span>
                  <span>{data.runtime.sentry_configured ? "Sentry on" : "Self-hosted"}</span>
                </div>
              </div>
            </section>

            {/* Detailed operational tabs */}
            <Tabs defaultValue="incidents" className="space-y-4">
              <TabsList className="flex flex-wrap h-auto gap-1 bg-muted/60 p-1">
                <TabsTrigger value="incidents" className="text-xs">Incidents ({data.incidents.length})</TabsTrigger>
                <TabsTrigger value="frontend" className="text-xs">Frontend ({frontendIncidents.length})</TabsTrigger>
                <TabsTrigger value="api" className="text-xs">API &amp; CORS</TabsTrigger>
                <TabsTrigger value="ai" className="text-xs">AI &amp; WebSocket</TabsTrigger>
                <TabsTrigger value="tests" className="text-xs">Automated tests ({data.test_runs.length})</TabsTrigger>
                <TabsTrigger value="healing" className="text-xs">Self-healing ({data.healing_reports.length})</TabsTrigger>
                <TabsTrigger value="deployments" className="text-xs">Deployments &amp; alerts</TabsTrigger>
              </TabsList>

              <TabsContent value="incidents" className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="p-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-medium">Grouped incidents</h3>
                  <div className="flex items-center gap-2 text-xs">
                    <select
                      aria-label="Filter incidents by severity"
                      value={severityFilter}
                      onChange={(e) => setSeverityFilter(e.target.value)}
                      className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value="all">All severities</option>
                      <option value="critical">Critical</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                    <select
                      aria-label="Filter incidents by source"
                      value={sourceFilter}
                      onChange={(e) => setSourceFilter(e.target.value)}
                      className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value="all">All sources</option>
                      <option value="frontend">Frontend</option>
                      <option value="backend">Backend</option>
                    </select>
                  </div>
                </div>
                {filteredIncidents.length === 0 ? (
                  <EmptyRow message="No incidents match the active filters" />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40 text-muted-foreground border-b border-border">
                        <tr>
                          <th className="text-left font-medium px-4 py-2.5">Severity</th>
                          <th className="text-left font-medium px-4 py-2.5">Module</th>
                          <th className="text-left font-medium px-4 py-2.5">Summary</th>
                          <th className="text-right font-medium px-4 py-2.5">Count</th>
                          <th className="text-left font-medium px-4 py-2.5">Status</th>
                          <th className="text-left font-medium px-4 py-2.5">Last seen</th>
                          <th className="text-right font-medium px-4 py-2.5">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {filteredIncidents.map((inc) => (
                          <tr key={inc.id} className="hover:bg-muted/30 transition-colors">
                            <td className={`px-4 py-3 font-medium ${severityTone(inc.severity)}`}>{inc.severity}</td>
                            <td className="px-4 py-3 font-mono text-[11px]">{inc.module}</td>
                            <td className="px-4 py-3 max-w-md truncate">{inc.title}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">{inc.count}</td>
                            <td className="px-4 py-3">
                              <span className={`px-2 py-0.5 rounded-full text-[11px] border ${statusTone(inc.status)}`}>
                                {inc.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{formatTime(inc.last_seen)}</td>
                            <td className="px-4 py-3 text-right">
                              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setSelectedIncident(inc)}>
                                Inspect
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="frontend" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="p-4 border-b border-border">
                    <h3 className="text-sm font-medium">Frontend exceptions and network errors</h3>
                  </div>
                  {frontendIncidents.length === 0 ? (
                    <EmptyRow message="No frontend runtime errors reported" />
                  ) : (
                    <div className="divide-y divide-border">
                      {frontendIncidents.map((inc) => (
                        <div key={inc.id} className="p-4 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className={`font-medium ${severityTone(inc.severity)}`}>{inc.category}</span>
                            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{inc.count} hits</span>
                          </div>
                          <p className="text-xs break-words">{inc.last_message}</p>
                          <p className="text-[11px] text-muted-foreground font-mono">{inc.route || "/"} · {formatTime(inc.last_seen)}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="p-4 border-b border-border">
                    <h3 className="text-sm font-medium">Page load performance</h3>
                  </div>
                  {data.frontend_perf.length === 0 ? (
                    <EmptyRow message="No Web Vitals samples captured yet" />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/40 text-muted-foreground border-b border-border">
                          <tr>
                            <th className="text-left font-medium px-4 py-2">Route</th>
                            <th className="text-right font-medium px-4 py-2">TTFB</th>
                            <th className="text-right font-medium px-4 py-2">DOM</th>
                            <th className="text-right font-medium px-4 py-2">Load</th>
                            <th className="text-right font-medium px-4 py-2">FCP</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border font-mono tabular-nums text-[11px]">
                          {data.frontend_perf.map((p, idx) => (
                            <tr key={`${p.timestamp}-${idx}`}>
                              <td className="px-4 py-2 font-sans">{p.route}</td>
                              <td className="px-4 py-2 text-right">{p.ttfb_ms ?? "—"}</td>
                              <td className="px-4 py-2 text-right">{p.dom_ready_ms ?? "—"}</td>
                              <td className="px-4 py-2 text-right">{p.load_ms ?? "—"}</td>
                              <td className="px-4 py-2 text-right">{p.fcp_ms ?? "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="api" className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 rounded-xl border border-border bg-card overflow-hidden">
                  <div className="p-4 border-b border-border flex items-center justify-between">
                    <h3 className="text-sm font-medium">Top API routes</h3>
                    <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                      p99 {data.summary.latency_p99_ms} ms · {data.summary.validation_errors} validation errors
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40 text-muted-foreground border-b border-border">
                        <tr>
                          <th className="text-left font-medium px-4 py-2">Route</th>
                          <th className="text-right font-medium px-4 py-2">Calls</th>
                          <th className="text-right font-medium px-4 py-2">5xx</th>
                          <th className="text-right font-medium px-4 py-2">Avg ms</th>
                          <th className="text-right font-medium px-4 py-2">Max ms</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border font-mono tabular-nums text-[11px]">
                        {data.top_routes.map((r) => (
                          <tr key={r.route}>
                            <td className="px-4 py-2 max-w-xs truncate">{r.route}</td>
                            <td className="px-4 py-2 text-right">{r.count}</td>
                            <td className={`px-4 py-2 text-right ${r.errors > 0 ? "text-red-600 dark:text-red-400" : ""}`}>{r.errors}</td>
                            <td className="px-4 py-2 text-right">{r.avg_ms}</td>
                            <td className="px-4 py-2 text-right">{r.max_ms}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-card p-4 space-y-4">
                  <h3 className="text-sm font-medium">Auth &amp; module CRUD</h3>
                  <div className="space-y-2 text-xs">
                    {Object.entries(data.auth).map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between py-1 border-b border-border/50 last:border-0">
                        <span className="text-muted-foreground">{k.replace(/_/g, " ")}</span>
                        <span className="font-mono tabular-nums">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="ai" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="p-4 border-b border-border">
                    <h3 className="text-sm font-medium">AI model telemetry</h3>
                  </div>
                  {data.components.ai.models.length === 0 ? (
                    <EmptyRow message="No AI calls recorded since startup" />
                  ) : (
                    <div className="divide-y divide-border text-xs">
                      {data.components.ai.models.map((m) => (
                        <div key={`${m.provider}-${m.model}`} className="p-4 flex items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <p className="font-mono text-[11px] font-medium truncate">{m.provider}:{m.model}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {m.fallbacks} fallbacks · {m.malformed_responses} malformed JSON
                            </p>
                            {m.last_error && <p className="text-[11px] text-red-600 dark:text-red-400 truncate">{m.last_error}</p>}
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0 text-[11px]">
                            <p>{m.calls} calls / {m.errors} err</p>
                            <p className="text-muted-foreground">{m.avg_latency_ms} ms avg</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <h3 className="text-sm font-medium">WebSocket &amp; database details</h3>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <KeyValue label="WS connects" value={String(data.components.websocket.total_connects)} />
                    <KeyValue label="WS disconnects" value={String(data.components.websocket.total_disconnects)} />
                    <KeyValue label="Heartbeat RTT" value={`${data.components.websocket.avg_heartbeat_rtt_ms} ms`} />
                    <KeyValue label="Messages sent" value={String(data.components.websocket.messages_sent)} />
                    <KeyValue label="WS auth rejected" value={String(data.components.websocket.auth_rejections)} />
                    <KeyValue label="Client reconnects" value={String(data.components.websocket.client_reconnects)} />
                    <KeyValue label="DB query failures" value={String(data.components.database.query_failures)} />
                    <KeyValue label="DB offline events" value={String(data.components.database.offline_events)} />
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="tests" className="space-y-4">
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="p-4 border-b border-border flex items-center justify-between">
                    <h3 className="text-sm font-medium">Automated test &amp; synthetic check runs</h3>
                    <Button variant="outline" size="sm" onClick={handleSyntheticCheck} disabled={runningCheck} className="h-7 text-xs gap-1.5">
                      <Play className="w-3 h-3" strokeWidth={1.5} />
                      Run now
                    </Button>
                  </div>
                  {data.test_runs.length === 0 ? (
                    <EmptyRow message="No test runs ingested yet. Click Run now to execute safe synthetic probes." />
                  ) : (
                    <div className="divide-y divide-border">
                      {data.test_runs.map((run) => (
                        <div key={run.id} className="p-4 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-medium">{run.suite}</span>
                              <span className="font-mono text-[11px] text-muted-foreground">{run.runner}</span>
                            </div>
                            <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                              <span className="text-emerald-700 dark:text-emerald-400">{run.passed} passed</span>
                              <span className={run.failed > 0 ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}>{run.failed} failed</span>
                              <span className="text-muted-foreground">{run.duration_ms} ms</span>
                              <span className="text-muted-foreground">{formatTime(run.timestamp)}</span>
                            </div>
                          </div>
                          {run.checks && run.checks.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                              {run.checks.map((c) => (
                                <div key={c.name} className="rounded-lg border border-border/70 px-3 py-2 text-[11px] flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="font-mono truncate">{c.name}</p>
                                    <p className="text-muted-foreground truncate">{c.detail}</p>
                                  </div>
                                  <span className={`px-1.5 py-0.5 rounded border shrink-0 ${statusTone(c.status)}`}>{c.status}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="healing" className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 rounded-xl border border-border bg-card overflow-hidden">
                  <div className="p-4 border-b border-border">
                    <h3 className="text-sm font-medium">AI debugging &amp; self-healing reports</h3>
                    <p className="text-xs text-muted-foreground">All code changes require human review and approval before merge</p>
                  </div>
                  {data.healing_reports.length === 0 ? (
                    <EmptyRow message="No investigation reports yet. Inspect an incident to run the debugger agent." />
                  ) : (
                    <div className="divide-y divide-border">
                      {data.healing_reports.map((r) => (
                        <div key={r.id} className="p-4 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <GitBranch className="w-3.5 h-3.5 text-muted-foreground" strokeWidth={1.5} />
                              <span className="font-mono text-[11px]">{r.id}</span>
                              <span className="text-muted-foreground">({r.analysis_engine})</span>
                            </div>
                            <span className={`px-2 py-0.5 rounded-full text-[11px] border ${statusTone(r.status)}`}>{r.approval_status}</span>
                          </div>
                          <p><span className="text-muted-foreground">Root cause:</span> {r.root_cause}</p>
                          <p><span className="text-muted-foreground">Proposed fix:</span> {r.proposed_fix}</p>
                          <p className="text-[11px] text-muted-foreground font-mono">
                            Safe action: {r.safe_auto_action} — {r.auto_action_result}
                          </p>
                          {r.approval_status === "pending_human_approval" && (
                            <div className="flex items-center gap-2 pt-1">
                              <Button size="sm" className="h-7 text-xs gap-1" onClick={() => void handleReviewReport(r.id, "approved")}>
                                <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                                Approve PR plan
                              </Button>
                              <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => void handleReviewReport(r.id, "rejected")}>
                                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                                Reject
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-border bg-card p-4 space-y-4 text-xs">
                  <h3 className="text-sm font-medium">Safety guardrails</h3>
                  <div>
                    <p className="font-medium text-emerald-700 dark:text-emerald-400 mb-1.5">Allowed automatically</p>
                    <ul className="space-y-1 text-muted-foreground font-mono text-[11px]">
                      {(policy?.allowed_auto_actions || []).map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="pt-3 border-t border-border">
                    <p className="font-medium text-red-700 dark:text-red-400 mb-1.5">Blocked automatically</p>
                    <ul className="space-y-1 text-muted-foreground font-mono text-[11px]">
                      {(policy?.forbidden_actions || []).map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="deployments" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="p-4 border-b border-border flex items-center gap-2">
                    <Clock className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} />
                    <h3 className="text-sm font-medium">Recent deployments</h3>
                  </div>
                  <div className="divide-y divide-border text-xs">
                    {data.deployments.map((d) => (
                      <div key={d.id} className="p-4 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-mono text-[11px] font-medium">{d.version} · {d.environment}</p>
                          <p className="text-muted-foreground">{d.notes}</p>
                        </div>
                        <span className="text-[11px] text-muted-foreground whitespace-nowrap">{formatTime(d.timestamp)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="p-4 border-b border-border flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} />
                    <h3 className="text-sm font-medium">Critical alert feed</h3>
                  </div>
                  {data.alerts.length === 0 ? (
                    <EmptyRow message="No critical alerts dispatched" />
                  ) : (
                    <div className="divide-y divide-border text-xs">
                      {data.alerts.map((a) => (
                        <div key={a.id} className="p-4 space-y-1">
                          <div className="flex items-center justify-between">
                            <span className={`font-medium ${severityTone(a.severity)}`}>{a.severity} · {a.module}</span>
                            <span className="text-[11px] text-muted-foreground">{formatTime(a.timestamp)}</span>
                          </div>
                          <p>{a.title}</p>
                          <p className="text-[11px] text-muted-foreground">Channels: {a.channels.join(", ")}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </TabsContent>
            </Tabs>
          </>
        ) : null}
      </main>

      {/* Incident details modal */}
      {selectedIncident && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Incident details"
        >
          <div className="bg-card border border-border rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <p className="font-mono text-[11px] text-muted-foreground">{selectedIncident.id} · {selectedIncident.module}</p>
                <h3 className="text-base font-semibold break-words">{selectedIncident.title}</h3>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSelectedIncident(null)} aria-label="Close incident dialog" className="h-8 w-8 p-0">
                <X className="w-4 h-4" strokeWidth={1.5} />
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <KeyValue label="Severity" value={selectedIncident.severity} />
              <KeyValue label="Occurrences" value={String(selectedIncident.count)} />
              <KeyValue label="Affected users" value={String(selectedIncident.affected_user_count)} />
              <KeyValue label="Status" value={selectedIncident.status} />
            </div>

            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Error message (PII redacted)</p>
              <p className="text-xs bg-muted/60 rounded-lg p-3 font-mono break-words">{selectedIncident.last_message}</p>
            </div>

            {selectedIncident.stack && (
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Stack trace</p>
                <pre className="text-[11px] bg-muted/60 rounded-lg p-3 font-mono overflow-x-auto max-h-48">{selectedIncident.stack}</pre>
              </div>
            )}

            {selectedIncident.sample_request_ids.length > 0 && (
              <div className="text-[11px] font-mono text-muted-foreground">
                Request IDs: {selectedIncident.sample_request_ids.join(", ")}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleInvestigate(selectedIncident.id)}
                disabled={investigatingId === selectedIncident.id}
                className="gap-1.5 text-xs"
              >
                <Terminal className="w-3.5 h-3.5" strokeWidth={1.5} />
                {investigatingId === selectedIncident.id ? "Investigating..." : "Run AI investigation"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleIncidentStatus(selectedIncident.id, "acknowledged")}
                className="text-xs"
              >
                Acknowledge
              </Button>
              <Button
                size="sm"
                onClick={() => void handleIncidentStatus(selectedIncident.id, "resolved")}
                className="gap-1.5 text-xs"
              >
                <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                Mark resolved
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatCell({ label, value, meta }: { label: string; value: string; meta: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-medium tabular-nums leading-tight">{value}</p>
      <p className="text-[11px] text-muted-foreground truncate">{meta}</p>
    </div>
  );
}

function SubsystemRow({ icon, label, status, meta }: { icon: React.ReactNode; label: string; status: string; meta: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="text-muted-foreground shrink-0">{icon}</span>
        <div className="min-w-0">
          <p className="font-medium truncate">{label}</p>
          <p className="text-[11px] text-muted-foreground truncate">{meta}</p>
        </div>
      </div>
      <span className={`px-2 py-0.5 rounded-full text-[11px] border shrink-0 ${statusTone(status)}`}>{status}</span>
    </div>
  );
}

function KeyValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border/70 p-2.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-sm font-mono tabular-nums mt-0.5">{value}</p>
    </div>
  );
}

function EmptyRow({ message }: { message: string }) {
  return <div className="p-8 text-center text-xs text-muted-foreground">{message}</div>;
}
