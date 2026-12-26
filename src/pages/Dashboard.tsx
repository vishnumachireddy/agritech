import { useEffect, useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { ArrowRight, MapPin } from "lucide-react";
import { AgriLoader } from "@/components/ui/agri-loader";
import { contextService } from "@/services/voice/ContextService";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { API_BASE } from "@/config";

interface OrderItem {
  id: string;
  crop_name?: string;
  quantity?: number;
  total_price?: number;
  status?: string;
  created_at?: string;
  consumer_name?: string;
}

const schemes = [
  { name: "PM-KISAN", desc: "₹6,000/year income support for landholding farmers." },
  { name: "PM Fasal Bima Yojana", desc: "Crop insurance against natural weather risks." },
  { name: "Rythu Bharosa", desc: "Financial assistance and input subsidy." },
  { name: "Soil Health Card", desc: "Soil testing and nutrient dosage guidance." },
];

const Dashboard = () => {
  const { user } = useAuth();
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [stats, setStats] = useState({ totalCrops: 0, activeOrders: 0, revenue: 0, waterSaved: "0 L", pending: 0 });
  const [farmerRegion, setFarmerRegion] = useState("Not set");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchStats = async () => {
      if (!user) {
        setLoading(false);
        return;
      }

      try {
        if (user.region) setFarmerRegion(user.region);
        else if (user.user_metadata?.region) setFarmerRegion(user.user_metadata.region);

        let cropCount = user.primary_crop ? 1 : 0;
        if (user.secondary_crop && user.secondary_crop !== "none") cropCount += 1;
        if (cropCount === 0) cropCount = 1;

        let orderList: OrderItem[] = [];
        try {
          const res = await fetch(`${API_BASE}/orders?farmer_id=${user.id}`);
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) {
              orderList = data;
            }
          }
        } catch (err) {
          console.error("FastAPI orders fetch error:", err);
        }

        const activeOrdersCount = orderList.filter(
          (o) => o.status !== "delivered" && o.status !== "rejected"
        ).length;
        const pendingCount = orderList.filter((o) => o.status === "pending").length;
        const totalRev = orderList
          .filter((o) => o.status === "delivered")
          .reduce((sum, o) => sum + Number(o.total_price || 0), 0);

        const waterMap: Record<string, string> = { High: "3,200 L", Medium: "2,450 L", Low: "1,100 L" };
        const waterLabel = waterMap[user.water_availability || "Medium"] || "2,450 L";

        setOrders(orderList);
        setStats({
          totalCrops: cropCount,
          activeOrders: activeOrdersCount,
          revenue: totalRev,
          waterSaved: waterLabel,
          pending: pendingCount,
        });
      } catch (err) {
        console.error("Dashboard fetch error:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchStats();

    const channel = supabase
      .channel("dashboard-orders")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders", filter: `farmer_id=eq.${user?.id}` },
        () => fetchStats()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user]);

  useEffect(() => {
    if (!loading) {
      contextService.setScreenData("dashboard", {
        ...stats,
        recentOrders: orders.slice(0, 5),
      });
    }
  }, [loading, stats, orders]);

  const statusBreakdown = useMemo(() => {
    const stages = [
      { key: "pending", label: "Pending" },
      { key: "accepted", label: "Accepted" },
      { key: "packed", label: "Packed" },
      { key: "out_for_delivery", label: "In transit" },
      { key: "delivered", label: "Delivered" },
      { key: "rejected", label: "Rejected" },
    ];
    return stages.map((stage) => ({
      stage: stage.label,
      count: orders.filter((o) => (o.status || "pending") === stage.key).length,
    }));
  }, [orders]);

  const recentOrders = useMemo(() => orders.slice(0, 5), [orders]);

  const statCards = [
    { label: "Registered crops", value: loading ? "—" : String(stats.totalCrops), detail: "Active in profile" },
    {
      label: "Active orders",
      value: loading ? "—" : String(stats.activeOrders),
      detail: stats.pending > 0 ? `${stats.pending} awaiting review` : "None pending review",
    },
    { label: "Delivered revenue", value: loading ? "—" : `₹${stats.revenue.toLocaleString("en-IN")}`, detail: "From completed orders" },
    { label: "Water benchmark", value: loading ? "—" : stats.waterSaved, detail: `Availability: ${user?.water_availability || "Medium"}` },
  ];

  const statusBadgeVariant = (status?: string) => {
    if (status === "rejected") return "destructive" as const;
    if (status === "pending") return "outline" as const;
    if (status === "delivered") return "default" as const;
    return "secondary" as const;
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-border">
        <div>
          <p className="meta-mono text-xs text-muted-foreground inline-flex items-center gap-1.5 mb-1.5">
            <MapPin className="w-3.5 h-3.5 text-primary" strokeWidth={1.5} />
            <span>{farmerRegion}</span>
          </p>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Dashboard
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/farmer/spray-booking">Book spray service</Link>
          </Button>
          <Button asChild size="sm">
            <Link to="/farmer/crop-scanner">Scan crop leaf</Link>
          </Button>
        </div>
      </div>

      {/* Stat row (numbers only, equal height) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {statCards.map((s) => (
          <div
            key={s.label}
            className="rounded-xl border border-border bg-card p-5 card-shadow flex flex-col justify-between min-h-[112px]"
          >
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="mt-2 text-2xl sm:text-[28px] font-medium tracking-[-0.02em] leading-none tabular-nums text-foreground">
              {s.value}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">{s.detail}</p>
          </div>
        ))}
      </div>

      {/* Primary analytical row: 2/3 chart + 1/3 list */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
        <div className="lg:col-span-2 rounded-xl border border-border bg-card p-5 sm:p-6 card-shadow flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="text-base font-medium text-foreground">Orders by stage</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Live breakdown of incoming produce orders linked to your account
              </p>
            </div>
            <span className="meta-mono text-xs text-muted-foreground tabular-nums">
              {orders.length} total
            </span>
          </div>

          {loading ? (
            <div className="h-[280px] flex items-center justify-center text-sm text-muted-foreground">
              <AgriLoader variant="plant" size="lg" layout="stack" label="Preparing your dashboard..." />
            </div>
          ) : orders.length === 0 ? (
            <div className="h-[280px] rounded-lg border border-dashed border-border flex flex-col items-center justify-center text-center px-6">
              <p className="text-sm font-medium text-foreground">No orders recorded yet</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                Publish a production batch in Demand &amp; Supply to start receiving direct orders from buyers.
              </p>
              <Button asChild variant="outline" size="sm" className="mt-4">
                <Link to="/farmer/demand-supply">Open Demand &amp; Supply</Link>
              </Button>
            </div>
          ) : (
            <div className="w-full h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={statusBreakdown} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="2 4" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis
                    dataKey="stage"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "IBM Plex Mono, monospace" }}
                  />
                  <YAxis
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "IBM Plex Mono, monospace" }}
                  />
                  <Tooltip
                    cursor={{ fill: "hsl(var(--muted))" }}
                    contentStyle={{
                      backgroundColor: "hsl(var(--card))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: 8,
                      fontSize: 12,
                      color: "hsl(var(--foreground))",
                    }}
                  />
                  <Bar dataKey="count" name="Orders" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Attention & Schemes */}
        <div className="rounded-xl border border-border bg-card p-5 sm:p-6 card-shadow flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-medium text-foreground">Government schemes</h2>
            <Link
              to="/farmer/govt-schemes"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              View all <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </Link>
          </div>
          <div className="divide-y divide-border flex-1">
            {schemes.map((s) => (
              <div key={s.name} className="py-3 first:pt-0 last:pb-0">
                <p className="text-sm font-medium text-foreground">{s.name}</p>
                <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
          {stats.pending > 0 && (
            <div className="mt-5 pt-4 border-t border-border flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-foreground">Pending action</p>
                <p className="text-xs text-muted-foreground truncate">
                  {stats.pending} order{stats.pending > 1 ? "s" : ""} need acceptance
                </p>
              </div>
              <Button asChild size="sm" variant="outline" className="shrink-0">
                <Link to="/farmer/orders">Review</Link>
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Recent orders ledger */}
      <div className="rounded-xl border border-border bg-card card-shadow overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-medium text-foreground">Recent orders</h2>
            <p className="text-xs text-muted-foreground">Latest five records returned from the order service</p>
          </div>
          <Link
            to="/farmer/orders"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline shrink-0"
          >
            All orders <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-muted-foreground">
            {loading ? (
              <AgriLoader variant="plant" size="sm" iconClassName="text-primary" label="Preparing your dashboard..." />
            ) : (
              "No orders to display."
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm min-w-[560px]">
              <thead>
                <tr className="border-b border-border bg-surface-deep text-xs text-muted-foreground">
                  <th className="py-2.5 px-5 font-medium">Order ID</th>
                  <th className="py-2.5 px-4 font-medium">Crop</th>
                  <th className="py-2.5 px-4 font-medium">Buyer</th>
                  <th className="py-2.5 px-4 font-medium text-right">Quantity</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-5 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {recentOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-muted/40 transition-colors duration-150">
                    <td className="py-3 px-5 meta-mono text-xs text-muted-foreground">
                      #{String(order.id || "").slice(0, 8)}
                    </td>
                    <td className="py-3 px-4 font-medium text-foreground">{order.crop_name || "Produce"}</td>
                    <td className="py-3 px-4 text-muted-foreground">{order.consumer_name || "Buyer"}</td>
                    <td className="py-3 px-4 text-right tabular-nums text-muted-foreground">
                      {order.quantity ?? "—"} kg
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium text-foreground">
                      ₹{Number(order.total_price || 0).toLocaleString("en-IN")}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <Badge variant={statusBadgeVariant(order.status)} className="capitalize">
                        {(order.status || "pending").replace(/_/g, " ")}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default Dashboard;
