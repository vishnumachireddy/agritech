import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Sprout, TrendingUp, Droplets, AlertTriangle, Shield, ArrowRight, Heart, ChevronDown, IndianRupee, Package } from "lucide-react";
import { toast } from "sonner";
import { contextService } from "@/services/voice/ContextService";
import { API_BASE } from "@/config";

const Dashboard = () => {
  const { user } = useAuth();
  const [stats, setStats] = useState({ totalCrops: 0, activeOrders: 0, revenue: 0, waterSaved: "0L", alerts: 0 });
  const [orders, setOrders] = useState<any[]>([]);
  const [farmerRegion, setFarmerRegion] = useState("Your Region");
  const [loading, setLoading] = useState(true);
  const [schemes, setSchemes] = useState<{ name: string; title?: string; desc: string }[]>([]);
  const [schemesError, setSchemesError] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);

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
            pendingCount = data.filter((o: any) => o.status === "pending").length;
            totalRev = data.filter((o: any) => o.status === "delivered").reduce((sum: number, o: any) => sum + Number(o.total_price || 0), 0);
          }
        } else if (ordersResult.status === "rejected") {
          console.error("FastAPI orders fetch error:", ordersResult.reason);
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
    { label: "Total Crops", value: loading ? "..." : String(stats.totalCrops), sub: "Your registered crops", icon: Sprout, color: "text-primary" },
    { label: "Active Orders", value: loading ? "..." : String(stats.activeOrders), sub: stats.activeOrders > 0 ? `${stats.alerts} pending` : "No active orders", icon: Package, color: "text-agri-blue" },
    { label: "Revenue", value: loading ? "..." : `₹${stats.revenue.toLocaleString()}`, sub: "From delivered orders", icon: IndianRupee, color: "text-agri-teal" },
    { label: "Water Saved", value: loading ? "..." : stats.waterSaved, sub: "Based on availability", icon: Droplets, color: "text-agri-amber" },
  ];

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Hero */}
      <div className="agri-gradient rounded-2xl p-5 sm:p-6 md:p-8 text-primary-foreground">
        <p className="text-xs font-medium text-primary-foreground/80 mb-2">
          Farm Overview
        </p>
        <h1 className="text-2xl sm:text-3xl font-display font-semibold mb-2 tracking-tight">
          {user?.full_name ? `${user.full_name}'s Farm` : "Farmer Dashboard"}
        </h1>
        <p className="text-primary-foreground/85 max-w-lg text-sm sm:text-base">
          Monitor active crops, incoming buyer orders, expected yield, and live government schemes.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <div className="flex items-center gap-2">
            <span className="text-primary-foreground/75">Region:</span>
            <span className="font-semibold">{farmerRegion}</span>
          </div>
          {user?.total_yield ? (
            <div className="flex items-center gap-2">
              <span className="text-primary-foreground/75">Expected yield:</span>
              <span className="font-semibold tabular-nums">{Number(user.total_yield).toLocaleString("en-IN")} kg</span>
            </div>
          ) : null}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((s) => (
          <div key={s.label} className="bg-card rounded-xl p-5 card-shadow border border-border">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{s.label}</span>
              <s.icon className={`w-5 h-5 ${s.color}`} />
            </div>
            <p className="text-2xl font-display font-bold text-foreground">{s.value}</p>
            <p className="text-xs text-muted-foreground mt-1">{s.sub}</p>
          </div>
        ))}
      </div>

      {/* Government Schemes */}
      <div className="bg-card rounded-xl p-4 sm:p-6 card-shadow border border-border">
        <div className="flex items-center gap-3 mb-4">
          <Shield className="w-7 h-7 sm:w-8 sm:h-8 text-primary shrink-0" />
          <div>
            <h2 className="font-display font-bold text-base sm:text-lg uppercase tracking-wide">Government Schemes</h2>
            <p className="text-xs text-muted-foreground">Subsidies & Financial Aid</p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {schemes.length > 0 ? (
            schemes.map((s) => (
              <div key={s.name} className="p-3 rounded-lg border border-border hover:border-primary/30 transition-colors">
                <p className="font-semibold text-sm text-foreground">{s.name}</p>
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
        <button className="mt-4 flex items-center gap-2 text-primary text-sm font-medium hover:underline">
          View All <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Bottom row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        {/* Decision Score */}
        <div className="lg:col-span-2 bg-card rounded-xl p-4 sm:p-6 card-shadow border border-border">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-semibold text-base">Order Readiness Score</h3>
              <p className="text-sm text-muted-foreground mt-0.5">Status: <span className="text-primary font-medium">{stats.alerts === 0 ? "Up to date" : "Needs attention"}</span></p>
              <span className="inline-flex items-center gap-1 mt-2 text-xs text-muted-foreground">
                Calculated from your live orders
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl border-2 border-primary flex flex-col items-center justify-center shrink-0">
                <Heart className="w-4 h-4 text-primary mb-1" />
                <span className="text-xl sm:text-2xl font-display font-bold text-primary">
                  {stats.alerts === 0 ? "100%" : `${Math.max(0, 100 - stats.alerts * 10)}%`}
                </span>
              </div>
              <button className="px-3 py-1.5 rounded-lg border border-border text-sm text-muted-foreground hover:bg-muted h-fit">
                WHY? <ChevronDown className="w-3 h-3 inline ml-1" />
              </button>
            </div>
          </div>
        </div>

        {/* Revenue Card */}
        <div className="bg-card rounded-xl p-4 sm:p-6 card-shadow border border-border">
          <p className="text-xs font-semibold text-agri-orange uppercase tracking-wider">Total Revenue</p>
          <p className="text-2xl sm:text-3xl font-display font-bold text-primary mt-2">₹{stats.revenue.toLocaleString()}</p>
          <p className="text-xs text-muted-foreground mt-2">From {stats.activeOrders} active + delivered orders.</p>
          <div className="mt-4 flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Efficiency Rating</span>
            <span className="px-2 py-0.5 bg-accent text-primary font-semibold rounded-full">
              {stats.alerts === 0 ? "EXCELLENT" : "GOOD"}
            </span>
          </div>
        </div>
      </div>

      {/* Decision Trace */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        <div className="lg:col-span-2 bg-card rounded-xl p-4 sm:p-6 card-shadow border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="font-display font-semibold text-base">Farm Decision Summary</h3>
            <span className="px-2 py-1 bg-accent text-primary text-xs font-medium rounded-full">Season Analysis</span>
          </div>
          <div className="flex flex-wrap gap-6 sm:gap-8 mb-4">
            <div>
              <p className="text-xs text-muted-foreground">Pending Load Index</p>
              <p className="font-display font-bold text-xl">{stats.alerts > 0 ? Math.min(100, stats.alerts * 15) : 0} <span className="text-sm text-muted-foreground font-normal">/ 100</span></p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Operational Status</p>
              <p className="text-sm font-medium text-foreground">{stats.alerts > 0 ? `${stats.alerts} order(s) awaiting review` : "All orders handled"}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: "Crops", value: `${stats.totalCrops} registered`, color: "bg-primary" },
              { label: "Revenue", value: `₹${stats.revenue.toLocaleString()}`, color: "bg-agri-blue" },
              { label: "Orders", value: `${stats.activeOrders} active`, color: stats.alerts > 0 ? "bg-agri-red" : "bg-primary" },
              { label: "Region", value: farmerRegion, color: "bg-primary" },
            ].map((item) => (
              <div key={item.label} className="text-center p-2 rounded-lg bg-muted/30">
                <div className={`w-5 h-5 rounded-full ${item.color} mx-auto mb-1`} />
                <p className="text-[10px] uppercase text-muted-foreground tracking-wider">{item.label}</p>
                <p className="text-xs font-semibold text-foreground truncate">{item.value}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 p-3 bg-accent/50 rounded-lg">
            <p className="text-xs font-semibold text-agri-orange">Insights</p>
            <p className="text-xs text-muted-foreground">Your decisions are based on real-time data from your farm profile and orders.</p>
          </div>
        </div>

        <div className="bg-card rounded-xl p-6 card-shadow border border-border space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-accent flex items-center justify-center">
              <Shield className="w-5 h-5 text-primary" />
            </div>
            <div>
              <p className="text-xs uppercase text-muted-foreground tracking-wider">Crop Failure Early-Warning</p>
              <p className="font-display font-bold text-lg">{stats.alerts > 2 ? "Medium Risk" : "Low Risk"}</p>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            {stats.alerts > 2
              ? "You have multiple pending orders. Review them promptly."
              : "Stable conditions. Keep monitoring your orders."}
          </p>
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Confidence: {stats.alerts === 0 ? "85%" : "70%"}</span>
            <span className="text-primary font-semibold">Live Data</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
