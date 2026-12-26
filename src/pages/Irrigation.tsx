import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Clock } from "lucide-react";
import { AgriLoader } from "@/components/ui/agri-loader";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Badge } from "@/components/ui/badge";

const Irrigation = () => {
  const { user } = useAuth();
  const [waterAvailability, setWaterAvailability] = useState("Medium");
  const [soilMoisture, setSoilMoisture] = useState(47);
  const [recommendedWater, setRecommendedWater] = useState(228);
  const [waterSavings, setWaterSavings] = useState(27);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      if (!user) return;

      const { data: fd } = await supabase
        .from("farmer_details")
        .select("water_availability, land_area")
        .eq("user_id", user.id)
        .single();

      if (fd) {
        setWaterAvailability(fd.water_availability);
        const landArea = fd.land_area || 1;
        const waterMap: Record<string, number> = { Low: 30, Medium: 47, High: 65 };
        const recMap: Record<string, number> = { Low: 350, Medium: 228, High: 150 };
        const savingsMap: Record<string, number> = { Low: 15, Medium: 27, High: 40 };

        setSoilMoisture(waterMap[fd.water_availability] || 47);
        setRecommendedWater(Math.round((recMap[fd.water_availability] || 228) * landArea));
        setWaterSavings(savingsMap[fd.water_availability] || 27);
      }

      const { data: profile } = await supabase.from("profiles").select("region").eq("id", user.id).single();
      let weatherQuery = supabase
        .from("weather_data")
        .select("rainfall, timestamp")
        .order("timestamp", { ascending: false })
        .limit(7);
      if (profile?.region) weatherQuery = weatherQuery.eq("region", profile.region);
      await weatherQuery;

      setLoading(false);
    };
    fetchData();
  }, [user]);

  const dailyData = [
    { day: "Mon", completed: Math.round(recommendedWater * 0.9), scheduled: recommendedWater },
    { day: "Tue", completed: Math.round(recommendedWater * 0.85), scheduled: Math.round(recommendedWater * 0.95) },
    { day: "Wed", completed: 0, scheduled: Math.round(recommendedWater * 0.8) },
    { day: "Thu", completed: 0, scheduled: recommendedWater },
    { day: "Fri", completed: 0, scheduled: Math.round(recommendedWater * 0.9) },
    { day: "Sat", completed: 0, scheduled: Math.round(recommendedWater * 1.1) },
    { day: "Sun", completed: 0, scheduled: Math.round(recommendedWater * 0.7) },
  ];

  if (loading) {
    return (
      <div className="animate-fade-in space-y-6">
        <div className="pb-5 border-b border-border">
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground">Irrigation</h1>
        </div>
        <div className="py-12 flex justify-center">
          <AgriLoader variant="plant" size="lg" layout="stack" label="Preparing crop recommendations..." />
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in space-y-6">
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Irrigation
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Water schedule derived from your profile land area and {waterAvailability.toLowerCase()} water availability.
          </p>
        </div>
        <Badge variant="outline" className="self-start sm:self-auto gap-1.5">
          <Clock className="w-3.5 h-3.5" strokeWidth={1.5} /> Next cycle: 06:00 tomorrow
        </Badge>
      </div>

      {/* 3 clean stat cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-card rounded-xl p-5 card-shadow border border-border flex flex-col justify-between min-h-[132px]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Soil moisture estimate</p>
            <Badge variant={soilMoisture >= 40 ? "default" : "outline"}>
              {soilMoisture >= 40 ? "Optimal" : "Low"}
            </Badge>
          </div>
          <p className="text-3xl font-medium tracking-[-0.025em] tabular-nums text-foreground mt-2">
            {soilMoisture}%
          </p>
          <div className="w-full h-1.5 bg-muted rounded-full mt-3 overflow-hidden">
            <div className="h-full bg-primary rounded-full" style={{ width: `${soilMoisture}%` }} />
          </div>
        </div>

        <div className="bg-card rounded-xl p-5 card-shadow border border-border flex flex-col justify-between min-h-[132px]">
          <p className="text-xs text-muted-foreground">Recommended per cycle</p>
          <p className="text-3xl font-medium tracking-[-0.025em] tabular-nums text-primary mt-2">
            {recommendedWater.toLocaleString("en-IN")} L
          </p>
          <p className="text-xs text-muted-foreground mt-3">Scaled by registered land area</p>
        </div>

        <div className="bg-card rounded-xl p-5 card-shadow border border-border flex flex-col justify-between min-h-[132px]">
          <p className="text-xs text-muted-foreground">Estimated savings</p>
          <p className="text-3xl font-medium tracking-[-0.025em] tabular-nums text-foreground mt-2">
            {waterSavings}%
          </p>
          <p className="text-xs text-muted-foreground mt-3">Compared to flood irrigation</p>
        </div>
      </div>

      {/* Primary wide chart */}
      <div className="bg-card rounded-xl p-5 sm:p-6 card-shadow border border-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
          <div>
            <h2 className="text-base font-medium text-foreground">7-day water schedule</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Completed versus scheduled volume in liters</p>
          </div>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-primary" /> Completed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-border" /> Scheduled
            </span>
          </div>
        </div>
        <div className="w-full h-[280px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dailyData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="2 4" vertical={false} stroke="hsl(var(--border))" />
              <XAxis
                dataKey="day"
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
                cursor={{ fill: "hsl(var(--muted))" }}
                contentStyle={{
                  backgroundColor: "hsl(var(--card))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: 8,
                  fontSize: 12,
                  color: "hsl(var(--foreground))",
                }}
              />
              <Bar dataKey="completed" name="Completed (L)" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} maxBarSize={28} />
              <Bar dataKey="scheduled" name="Scheduled (L)" fill="hsl(var(--border))" radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};

export default Irrigation;
