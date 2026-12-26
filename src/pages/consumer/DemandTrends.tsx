import { useEffect, useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from "recharts";
import { Loader2 } from "lucide-react";

interface OrderData {
  crop_name: string;
  quantity: number;
  price_per_kg: number;
  total_price: number;
  status: string;
  created_at: string;
  farmer_id: string;
}

const DemandTrends = () => {
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [regions, setRegions] = useState<{ region: string; farmer_id: string }[]>([]);
  const [usingFallback, setUsingFallback] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedCrop, setSelectedCrop] = useState("all");

  const fetchData = async () => {
    if (orders.length === 0) setLoading(true);
    try {
      const [ordersRes, detailsRes] = await Promise.all([
        supabase.from("orders").select("crop_name, quantity, price_per_kg, total_price, status, created_at, farmer_id"),
        supabase.rpc("get_public_farmer_profiles"),
      ]);

      let fetchedOrders = Array.isArray(ordersRes.data) ? ordersRes.data : [];
      let fetchedProfiles = Array.isArray(detailsRes.data) ? detailsRes.data : [];
      let fallback = false;

      if (fetchedOrders.length === 0) {
        fallback = true;
        fetchedOrders = [
          { crop_name: "Organic Sona Masoori Rice", quantity: 500, price_per_kg: 55, total_price: 27500, status: "delivered", created_at: "2026-02-20T10:00:00Z", farmer_id: "farmer-demo-1" },
          { crop_name: "Organic Sona Masoori Rice", quantity: 300, price_per_kg: 58, total_price: 17400, status: "accepted", created_at: "2026-02-22T10:00:00Z", farmer_id: "farmer-demo-1" },
          { crop_name: "Raw Organic Cotton Bales", quantity: 200, price_per_kg: 120, total_price: 24000, status: "pending", created_at: "2026-02-23T10:00:00Z", farmer_id: "farmer-demo-1" },
          { crop_name: "Fresh Harvest Sharbati Wheat", quantity: 1000, price_per_kg: 42, total_price: 42000, status: "delivered", created_at: "2026-02-24T10:00:00Z", farmer_id: "farmer-demo-2" },
          { crop_name: "Fresh Harvest Sharbati Wheat", quantity: 1500, price_per_kg: 45, total_price: 67500, status: "accepted", created_at: "2026-02-25T10:00:00Z", farmer_id: "farmer-demo-2" },
        ];
      }

      if (fetchedProfiles.length === 0) {
        fetchedProfiles = [
          { id: "farmer-demo-1", region: "Andhra Pradesh" },
          { id: "farmer-demo-2", region: "Maharashtra" },
        ];
      }

      setUsingFallback(fallback);
      setOrders(fetchedOrders);
      setRegions(fetchedProfiles.map((p: any) => ({ region: p.region || "Andhra Pradesh", farmer_id: p.id })));
    } catch (err) {
      console.error("fetchData error in DemandTrends:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const channel = supabase
      .channel("demand_trends_orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => fetchData())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const activeOrders = useMemo(() => orders.filter((o) => o.status !== "rejected"), [orders]);
  const cropNames = useMemo(() => [...new Set(activeOrders.map((o) => o.crop_name))].sort(), [activeOrders]);

  const priceTrends = useMemo(() => {
    const filtered = selectedCrop === "all" ? activeOrders : activeOrders.filter((o) => o.crop_name === selectedCrop);
    const byDay: Record<string, { total: number; count: number }> = {};
    filtered.forEach((o) => {
      const day = new Date(o.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
      if (!byDay[day]) byDay[day] = { total: 0, count: 0 };
      byDay[day].total += o.price_per_kg;
      byDay[day].count += 1;
    });
    return Object.entries(byDay).map(([date, v]) => ({ date, avg_price: Math.round(v.total / v.count) }));
  }, [activeOrders, selectedCrop]);

  const demandCrops = useMemo(() => {
    const counts: Record<string, number> = {};
    activeOrders.forEach((o) => {
      counts[o.crop_name] = (counts[o.crop_name] || 0) + 1;
    });
    return Object.entries(counts)
      .map(([crop, count]) => ({
        crop,
        count,
        level: count >= 5 ? "Very high" : count >= 2 ? "Rising" : "Stable",
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [activeOrders]);

  const maxOrders = useMemo(() => Math.max(...demandCrops.map((d) => d.count), 1), [demandCrops]);

  const regionData = useMemo(() => {
    const farmerRegion = new Map(regions.map((r) => [r.farmer_id, r.region]));
    const byRegion: Record<string, { orders: number; quantity: number }> = {};
    activeOrders.forEach((o) => {
      const region = farmerRegion.get(o.farmer_id) || "Andhra Pradesh";
      if (!byRegion[region]) byRegion[region] = { orders: 0, quantity: 0 };
      byRegion[region].orders += 1;
      byRegion[region].quantity += o.quantity;
    });
    return Object.entries(byRegion)
      .map(([region, v]) => ({ region, ...v }))
      .sort((a, b) => b.orders - a.orders);
  }, [activeOrders, regions]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-sm text-muted-foreground gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-primary" strokeWidth={1.5} />
        <span>Loading market trends...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Demand and Trends
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Order price movements, high-demand crops, and regional volume.
          </p>
        </div>
        {usingFallback && <Badge variant="secondary">Sample order data</Badge>}
      </div>

      {/* Primary wide chart */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4">
          <div>
            <CardTitle>Average order rate (₹/kg)</CardTitle>
            <CardDescription>Derived from non-rejected orders</CardDescription>
          </div>
          <Select value={selectedCrop} onValueChange={setSelectedCrop}>
            <SelectTrigger className="w-full sm:w-[220px] h-9 bg-background"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All crops</SelectItem>
              {cropNames.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          {priceTrends.length === 0 ? (
            <p className="text-muted-foreground text-sm py-8 text-center">No price data available yet.</p>
          ) : (
            <div className="w-full h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={priceTrends} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="2 4" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis
                    dataKey="date"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "IBM Plex Mono, monospace" }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "IBM Plex Mono, monospace" }}
                  />
                  <Tooltip
                    formatter={(val: any) => [`₹${val}/kg`, "Average"]}
                    contentStyle={{
                      backgroundColor: "hsl(var(--card))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Line type="monotone" dataKey="avg_price" name="Avg ₹/kg" stroke="hsl(var(--primary))" strokeWidth={2} dot={{ r: 3, fill: "hsl(var(--primary))" }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Ranked demand list with thin bars */}
        <Card>
          <CardHeader>
            <CardTitle>Highest-demand crops</CardTitle>
            <CardDescription>Ranked by order count</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {demandCrops.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-6">No market demand data yet.</p>
            ) : (
              demandCrops.map((item, idx) => (
                <div key={item.crop} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-foreground truncate">{item.crop}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="meta-mono text-xs text-muted-foreground">{item.count} orders</span>
                      <Badge variant={item.level === "Very high" ? "default" : "secondary"}>{item.level}</Badge>
                    </div>
                  </div>
                  <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                    <div
                      className={idx === 0 ? "h-full bg-primary rounded-full" : "h-full bg-muted-foreground/40 rounded-full"}
                      style={{ width: `${Math.round((item.count / maxOrders) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Orders by region</CardTitle>
            <CardDescription>Order count grouped by farmer state</CardDescription>
          </CardHeader>
          <CardContent>
            {regionData.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-6">No regional data yet.</p>
            ) : (
              <div className="w-full h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={regionData} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="2 4" horizontal={false} stroke="hsl(var(--border))" />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "IBM Plex Mono, monospace" }}
                    />
                    <YAxis
                      dataKey="region"
                      type="category"
                      width={110}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="orders" name="Orders" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} maxBarSize={24} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default DemandTrends;
