import { useEffect, useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { MapPin, Calendar, ArrowRight } from "lucide-react";
import { AgriLoader } from "@/components/ui/agri-loader";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Badge } from "@/components/ui/badge";

const REGIONS = ["Telangana", "Andhra Pradesh", "Maharashtra", "Punjab", "Karnataka", "All Regions"];

const REGIONAL_BENCHMARKS: Record<string, { sowing: { name: string; value: number }[]; profit: { name: string; value: number }[]; top: string; best: string }> = {
  Telangana: {
    sowing: [
      { name: "Cotton", value: 42 },
      { name: "Rice", value: 36 },
      { name: "Maize", value: 14 },
      { name: "Pulses", value: 8 },
    ],
    profit: [
      { name: "Cotton", value: 82 },
      { name: "Pulses", value: 72 },
      { name: "Rice", value: 58 },
      { name: "Maize", value: 34 },
    ],
    top: "Cotton",
    best: "Cotton",
  },
  "Andhra Pradesh": {
    sowing: [
      { name: "Rice", value: 45 },
      { name: "Cotton", value: 25 },
      { name: "Chili", value: 18 },
      { name: "Sugarcane", value: 12 },
    ],
    profit: [
      { name: "Chili", value: 110 },
      { name: "Sugarcane", value: 90 },
      { name: "Cotton", value: 85 },
      { name: "Rice", value: 65 },
    ],
    top: "Rice",
    best: "Chili",
  },
  Maharashtra: {
    sowing: [
      { name: "Cotton", value: 38 },
      { name: "Soybean", value: 32 },
      { name: "Sugarcane", value: 18 },
      { name: "Pulses", value: 12 },
    ],
    profit: [
      { name: "Sugarcane", value: 95 },
      { name: "Cotton", value: 85 },
      { name: "Pulses", value: 74 },
      { name: "Soybean", value: 68 },
    ],
    top: "Cotton",
    best: "Sugarcane",
  },
  Punjab: {
    sowing: [
      { name: "Wheat", value: 52 },
      { name: "Rice", value: 36 },
      { name: "Cotton", value: 8 },
      { name: "Mustard", value: 4 },
    ],
    profit: [
      { name: "Cotton", value: 88 },
      { name: "Mustard", value: 62 },
      { name: "Rice", value: 55 },
      { name: "Wheat", value: 48 },
    ],
    top: "Wheat",
    best: "Cotton",
  },
  Karnataka: {
    sowing: [
      { name: "Maize", value: 35 },
      { name: "Sugarcane", value: 28 },
      { name: "Rice", value: 22 },
      { name: "Ragi", value: 15 },
    ],
    profit: [
      { name: "Sugarcane", value: 92 },
      { name: "Rice", value: 62 },
      { name: "Ragi", value: 45 },
      { name: "Maize", value: 36 },
    ],
    top: "Maize",
    best: "Sugarcane",
  },
  "All Regions": {
    sowing: [
      { name: "Rice", value: 35 },
      { name: "Wheat", value: 28 },
      { name: "Cotton", value: 20 },
      { name: "Maize", value: 11 },
      { name: "Sugarcane", value: 6 },
    ],
    profit: [
      { name: "Sugarcane", value: 90 },
      { name: "Cotton", value: 85 },
      { name: "Rice", value: 60 },
      { name: "Wheat", value: 45 },
      { name: "Maize", value: 35 },
    ],
    top: "Rice",
    best: "Sugarcane",
  },
};

const RegionalInsights = () => {
  const { user } = useAuth();
  const [region, setRegion] = useState("Telangana");
  const [sowingData, setSowingData] = useState<{ name: string; value: number }[]>([]);
  const [profitData, setProfitData] = useState<{ name: string; value: number }[]>([]);
  const [usingBenchmark, setUsingBenchmark] = useState(false);
  const [loading, setLoading] = useState(true);
  const [topCrop, setTopCrop] = useState("");
  const [bestProfit, setBestProfit] = useState("");

  useEffect(() => {
    if (user?.id) {
      supabase
        .from("profiles")
        .select("region")
        .eq("id", user.id)
        .single()
        .then(({ data }) => {
          if (data?.region && REGIONS.includes(data.region)) {
            setRegion(data.region);
          }
        });
    }
  }, [user]);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      setUsingBenchmark(false);
      try {
        const { data: farmers } = await supabase.rpc("get_public_farmer_profiles");
        const { data: details } = await supabase.from("farmer_details").select("*");

        if (farmers && Array.isArray(farmers) && details && Array.isArray(details) && details.length > 0) {
          const regionFarmerIds =
            region === "All Regions" || !region
              ? farmers.map((f: any) => f.id)
              : farmers.filter((f: any) => f.region === region).map((f: any) => f.id);

          const regionDetails = details.filter((d: any) => regionFarmerIds.includes(d.user_id));

          if (regionDetails.length > 0) {
            const cropCounts: Record<string, number> = {};
            const cropPrices: Record<string, { total: number; count: number }> = {};

            regionDetails.forEach((d: any) => {
              cropCounts[d.primary_crop] = (cropCounts[d.primary_crop] || 0) + (d.land_area || 1);
              if (!cropPrices[d.primary_crop]) cropPrices[d.primary_crop] = { total: 0, count: 0 };
              cropPrices[d.primary_crop].total += d.expected_price || 50;
              cropPrices[d.primary_crop].count += 1;
            });

            const totalArea = Object.values(cropCounts).reduce((a, b) => a + b, 0) || 1;
            const sowing = Object.entries(cropCounts)
              .map(([name, area]) => ({ name, value: Math.round((area / totalArea) * 100) }))
              .sort((a, b) => b.value - a.value);

            const profit = Object.entries(cropPrices)
              .map(([name, { total, count }]) => ({ name, value: Math.round(total / count) }))
              .sort((a, b) => b.value - a.value);

            setSowingData(sowing);
            setProfitData(profit);
            if (sowing.length > 0) setTopCrop(sowing[0].name);
            if (profit.length > 0) setBestProfit(profit[0].name);
            setLoading(false);
            return;
          }
        }

        const benchmark = REGIONAL_BENCHMARKS[region] || REGIONAL_BENCHMARKS["Telangana"];
        setSowingData(benchmark.sowing);
        setProfitData(benchmark.profit);
        setTopCrop(benchmark.top);
        setBestProfit(benchmark.best);
        setUsingBenchmark(true);
      } catch {
        const benchmark = REGIONAL_BENCHMARKS[region] || REGIONAL_BENCHMARKS["Telangana"];
        setSowingData(benchmark.sowing);
        setProfitData(benchmark.profit);
        setTopCrop(benchmark.top);
        setBestProfit(benchmark.best);
        setUsingBenchmark(true);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [region]);

  const season = new Date().getMonth() >= 5 && new Date().getMonth() <= 9 ? "Kharif" : "Rabi";
  const maxPrice = useMemo(() => Math.max(...profitData.map((d) => d.value), 1), [profitData]);

  return (
    <div className="animate-fade-in space-y-6">
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Regional Insights
          </h1>
          <p className="text-sm text-muted-foreground mt-1 flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-primary shrink-0" strokeWidth={1.5} />
            <span>{region} crop area share and average price per kg</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select region"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className="h-9 px-3 rounded-lg border border-input bg-card text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {REGIONS.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <Badge variant="outline" className="h-9 px-3 gap-1.5 rounded-lg">
            <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>{season}</span>
          </Badge>
          {usingBenchmark && (
            <Badge variant="secondary" className="h-9 px-3 rounded-lg">Reference benchmark</Badge>
          )}
        </div>
      </div>

      {loading ? (
        <div className="bg-card rounded-xl p-12 text-center card-shadow border border-border">
          <AgriLoader variant="market" size="lg" layout="stack" label="Fetching market prices..." />
        </div>
      ) : (
        <>
          {/* 2/3 wide chart + 1/3 ranked price list */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 bg-card rounded-xl p-5 sm:p-6 card-shadow border border-border">
              <div className="mb-5">
                <h2 className="text-base font-medium text-foreground">Cultivated area share</h2>
                <p className="text-xs text-muted-foreground mt-0.5">Percentage of registered land area in {region}</p>
              </div>
              <div className="w-full h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={sowingData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="2 4" vertical={false} stroke="hsl(var(--border))" />
                    <XAxis
                      dataKey="name"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                    />
                    <YAxis
                      unit="%"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "IBM Plex Mono, monospace" }}
                    />
                    <Tooltip
                      cursor={{ fill: "hsl(var(--muted))" }}
                      formatter={(val: any) => [`${val}%`, "Share"]}
                      contentStyle={{
                        backgroundColor: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="value" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} maxBarSize={48} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-card rounded-xl p-5 sm:p-6 card-shadow border border-border flex flex-col">
              <div className="mb-5">
                <h2 className="text-base font-medium text-foreground">Average price by crop</h2>
                <p className="text-xs text-muted-foreground mt-0.5">Realization in ₹/kg</p>
              </div>
              <div className="space-y-4 flex-1">
                {profitData.map((row, idx) => (
                  <div key={row.name} className="space-y-1.5">
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="font-medium text-foreground">{row.name}</span>
                      <span className="meta-mono text-foreground">₹{row.value}/kg</span>
                    </div>
                    <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                      <div
                        className={idx === 0 ? "h-full bg-primary rounded-full" : "h-full bg-muted-foreground/40 rounded-full"}
                        style={{ width: `${Math.round((row.value / maxPrice) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-card rounded-xl p-5 border border-border card-shadow flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">Seasonal summary — {region} ({season})</p>
              <p className="text-sm text-muted-foreground leading-relaxed">
                <span className="text-foreground font-medium">{topCrop || "—"}</span> holds the largest share of cultivated area, while{" "}
                <span className="text-foreground font-medium">{bestProfit || "—"}</span> records the highest average rate per kg.
              </p>
            </div>
            <Link
              to="/farmer/demand-supply"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline shrink-0"
            >
              Demand &amp; Supply <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
            </Link>
          </div>
        </>
      )}
    </div>
  );
};

export default RegionalInsights;
