import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Sprout, Droplets, Shield, ArrowRight, ChevronDown, IndianRupee, Package, AlertTriangle } from "lucide-react";
import { contextService } from "@/services/voice/ContextService";
import { API_BASE } from "@/config";

const Dashboard = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [stats, setStats] = useState({ totalCrops: 0, activeOrders: 0, deliveredOrders: 0, revenue: 0, waterSaved: "0L", alerts: 0 });
  const [orders, setOrders] = useState<any[]>([]);
  const [ordersError, setOrdersError] = useState(false);
  const [farmerRegion, setFarmerRegion] = useState("Your Region");
  const [loading, setLoading] = useState(true);
  const [schemes, setSchemes] = useState<{ name: string; title?: string; desc: string }[]>([]);
  const [schemesError, setSchemesError] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [showScoreInfo, setShowScoreInfo] = useState(false);

  useEffect(() => {
    const fetchStats = async () => {
      if (!user) {
        setLoading(false);
        return;
      }

      const token = localStorage.getItem("agri_token") || localStorage.getItem("access_token");
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

      try {
        if (user.region) setFarmerRegion(user.region);
        else if (user.user_metadata?.region) setFarmerRegion(user.user_metadata.region);

        let cropCount = user.primary_crop ? 1 : 0;
        if (user.secondary_crop && user.secondary_crop !== "none") cropCount += 1;

        let activeOrdersCount = 0;
        let deliveredCount = 0;
        let pendingCount = 0;
        let totalRev = 0;

        const fetchWithTimeout = async (url: string, opts: RequestInit, ms = 5000) => {
          const controller = new AbortController();
          const tid = setTimeout(() => controller.abort(), ms);
          try {
            return await fetch(url, { ...opts, signal: controller.signal });
          } finally {
            clearTimeout(tid);
          }
        };

        const [ordersResult, schemesResult, notifResult] = await Promise.allSettled([
          fetchWithTimeout(`${API_BASE}/orders?farmer_id=${encodeURIComponent(user.id)}`, { headers }),
          fetchWithTimeout(`${API_BASE}/government_schemes?limit=4`, { headers }),
          fetchWithTimeout(`${API_BASE}/notifications?user_id=${encodeURIComponent(user.id)}`, { headers }),
        ]);

        if (notifResult.status === "fulfilled" && notifResult.value.ok) {
          const nData = await notifResult.value.json();
          if (Array.isArray(nData)) {
            setNotifications(nData);
          }
        }

        if (ordersResult.status === "fulfilled" && ordersResult.value.ok) {
          const data = await ordersResult.value.json();
          if (Array.isArray(data)) {
            setOrders(data);
            activeOrdersCount = data.filter((o: any) => o.status !== "delivered" && o.status !== "rejected" && o.status !== "cancelled").length;
            deliveredCount = data.filter((o: any) => o.status === "delivered").length;
            pendingCount = data.filter((o: any) => o.status === "pending").length;
            totalRev = data.filter((o: any) => o.status === "delivered").reduce((sum: number, o: any) => sum + Number(o.total_price || 0), 0);
            setOrdersError(false);
          }
        } else {
          setOrdersError(true);
        }

        // Load real government schemes from backend (never invent hardcoded fallback)
        if (schemesResult.status === "fulfilled" && schemesResult.value.ok) {
          const scData = await schemesResult.value.json();
          if (Array.isArray(scData)) {
            setSchemes(
              scData.slice(0, 4).map((s: any) => ({
                name: s.title || s.name || "Scheme",
                title: s.title || s.name || "Scheme",
                desc: s.description || "",
              }))
            );
            setSchemesError(false);
          }
        } else {
          setSchemesError(true);
        }

        const waterMap: Record<string, string> = { High: "3,200L", Medium: "2,450L", Low: "1,100L" };
        const waterLabel = user.water_availability ? waterMap[user.water_availability] || "Not set" : "Not set";

        setStats({
          totalCrops: cropCount,
          activeOrders: activeOrdersCount,
          deliveredOrders: deliveredCount,
          revenue: totalRev,
          waterSaved: waterLabel,
          alerts: pendingCount,
        });
      } catch (err) {
        console.error("Dashboard fetch error:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchStats();

    // Realtime subscription for orders & schemes
    const channel = supabase
      .channel("dashboard-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `farmer_id=eq.${user?.id}` }, () => {
        fetchStats();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "government_schemes" }, () => {
        fetchStats();
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user]);

  useEffect(() => {
    if (!loading) {
      contextService.setScreenData("dashboard", {
        ...stats,
        pending: stats.alerts,
        farmerRegion,
        primaryCrop: user?.primary_crop || user?.primary_crops || null,
        secondaryCrop: user?.secondary_crop || null,
        expectedYield: user?.total_yield ?? null,
        schemes,
        notifications,
        unreadNotifications: notifications.filter((n) => !n.read).length,
        recentOrders: orders.slice(0, 5),
        allRecords: orders,
        visibleRecords: orders.slice(0, 5),
        availableActions: ["open_crop_scanner", "check_orders", "check_weather", "view_schemes"],
      });
    }
  }, [loading, stats, orders, farmerRegion, schemes, notifications, user]);

  const statCards = [
    { label: "Total crops", value: loading ? "..." : String(stats.totalCrops), sub: "Registered in profile", icon: Sprout },
    { label: "Active orders", value: loading ? "..." : String(stats.activeOrders), sub: stats.activeOrders > 0 ? `${stats.alerts} pending review` : "No active orders", icon: Package },
    { label: "Revenue", value: loading ? "..." : `₹${stats.revenue.toLocaleString("en-IN")}`, sub: `${stats.deliveredOrders} delivered order(s)`, icon: IndianRupee },
    { label: "Water estimate", value: loading ? "..." : stats.waterSaved, sub: "By availability tier", icon: Droplets },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-xl bg-card border border-border p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs text-muted-foreground mb-1">Farm overview</p>
            <h1 className="text-2xl sm:text-3xl font-display font-medium tracking-tight text-foreground">
              {user?.full_name ? `${user.full_name}'s farm` : "Farmer dashboard"}
            </h1>
            <p className="text-sm text-muted-foreground mt-1.5 max-w-xl">
              Track registered crops, buyer orders, delivered revenue, and active schemes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-sm shrink-0">
            <div>
              <span className="text-muted-foreground">Region: </span>
              <span className="font-medium text-foreground">{farmerRegion}</span>
            </div>
            {user?.total_yield ? (
              <div>
                <span className="text-muted-foreground">Expected yield: </span>
                <span className="font-medium text-foreground tabular-nums">{Number(user.total_yield).toLocaleString("en-IN")} kg</span>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {ordersError && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          Could not refresh order counts right now. Displayed figures may be incomplete.
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((s) => (
          <div key={s.label} className="bg-card rounded-xl p-5 border border-border">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs text-muted-foreground">{s.label}</span>
              <s.icon className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} />
            </div>
            <p className="text-2xl font-display font-medium tabular-nums text-foreground">{s.value}</p>
            <p className="text-xs text-muted-foreground mt-1">{s.sub}</p>
          </div>
        ))}
      </div>

      {/* Government Schemes */}
      <div className="bg-card rounded-xl p-5 border border-border">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <Shield className="w-4 h-4 text-primary shrink-0" strokeWidth={1.75} />
            <div>
              <h2 className="font-display font-medium text-base text-foreground">Government schemes</h2>
              <p className="text-xs text-muted-foreground">Subsidies and financial aid</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/farmer/govt-schemes")}
            className="flex items-center gap-1 text-primary text-xs font-medium hover:underline shrink-0"
          >
            View all <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {schemes.length > 0 ? (
            schemes.map((s) => (
              <div key={s.name} className="p-3.5 rounded-lg border border-border hover:border-primary/40 transition-colors">
                <p className="font-medium text-sm text-foreground">{s.name}</p>
                <p className="text-xs text-muted-foreground mt-1">{s.desc}</p>
              </div>
            ))
          ) : (
            <p className="text-xs text-muted-foreground col-span-full py-2">
              {schemesError
                ? "Could not retrieve live government schemes right now."
                : "No active government schemes found."}
            </p>
          )}
        </div>
      </div>

      {/* Readiness & Revenue */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        <div className="lg:col-span-2 bg-card rounded-xl p-5 border border-border space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-medium text-base">Order readiness score</h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Status: <span className="text-primary font-medium">{stats.alerts === 0 ? "Up to date" : "Needs attention"}</span>
              </p>
              <span className="inline-flex items-center gap-1 mt-1 text-xs text-muted-foreground">
                Calculated from pending buyer orders
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="px-4 py-2.5 rounded-lg border border-border bg-muted/40 text-center shrink-0">
                <span className="text-xl font-display font-medium tabular-nums text-foreground">
                  {stats.alerts === 0 ? "100%" : `${Math.max(0, 100 - stats.alerts * 10)}%`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowScoreInfo((v) => !v)}
                className="px-3 py-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:bg-muted transition-colors h-fit inline-flex items-center gap-1"
              >
                Details <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showScoreInfo ? "rotate-180" : ""}`} />
              </button>
            </div>
          </div>
          {showScoreInfo && (
            <p className="text-xs text-muted-foreground bg-muted/40 rounded-lg p-3 border border-border">
              Score starts at 100% and subtracts 10 points per pending order awaiting acceptance or dispatch ({stats.alerts} pending).
            </p>
          )}
        </div>

        <div className="bg-card rounded-xl p-5 border border-border">
          <p className="text-xs text-muted-foreground">Delivered revenue</p>
          <p className="text-2xl sm:text-3xl font-display font-medium tabular-nums text-foreground mt-1.5">
            ₹{stats.revenue.toLocaleString("en-IN")}
          </p>
          <p className="text-xs text-muted-foreground mt-2">
            From {stats.deliveredOrders} delivered order(s) ({stats.activeOrders} active).
          </p>
          <div className="mt-4 flex items-center justify-between text-xs pt-3 border-t border-border">
            <span className="text-muted-foreground">Queue health</span>
            <span className="font-medium text-primary">
              {stats.alerts === 0 ? "On track" : `${stats.alerts} awaiting review`}
            </span>
          </div>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        <div className="lg:col-span-2 bg-card rounded-xl p-5 border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="font-display font-medium text-base">Operational summary</h3>
            <span className="text-xs text-muted-foreground">Live profile data</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: "Crops", value: `${stats.totalCrops} registered` },
              { label: "Revenue", value: `₹${stats.revenue.toLocaleString("en-IN")}` },
              { label: "Orders", value: `${stats.activeOrders} active` },
              { label: "Region", value: farmerRegion },
            ].map((item) => (
              <div key={item.label} className="p-3 rounded-lg bg-muted/40 border border-border/60">
                <p className="text-xs text-muted-foreground">{item.label}</p>
                <p className="text-sm font-medium text-foreground tabular-nums truncate mt-0.5">{item.value}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-card rounded-xl p-5 border border-border flex flex-col justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Order backlog risk</p>
            <p className="font-display font-medium text-lg">{stats.alerts > 2 ? "Elevated" : "Low"}</p>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {stats.alerts > 2
              ? `${stats.alerts} buyer orders are pending review in Farmer orders.`
              : "Order queue is manageable. Open Farmer orders to manage dispatches."}
          </p>
          <button
            type="button"
            onClick={() => navigate("/farmer/orders")}
            className="text-xs font-medium text-primary hover:underline self-start"
          >
            Open orders
          </button>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
