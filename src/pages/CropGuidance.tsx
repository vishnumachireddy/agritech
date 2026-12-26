import { useState } from "react";
import { Sprout, TestTube, Coins, TrendingUp, MessageSquare, Send, Lightbulb, CheckCircle, AlertTriangle } from "lucide-react";
import { AgriLoader, AgriLoaderIcon } from "@/components/ui/agri-loader";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { locationData } from "@/data/locationData";
import { API_BASE as GLOBAL_API_BASE } from "@/config";
import { useLanguage } from "@/hooks/useLanguage";

const API_BASE = `${GLOBAL_API_BASE}/crop-guidance`;

const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs = 5000) => {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return res;
  } catch (err) {
    clearTimeout(id);
    throw err;
  }
};

const soilOptions = [
  { label: "Loamy", value: "Loamy" }, { label: "Clay", value: "Clay" }, { label: "Sandy", value: "Sandy" },
  { label: "Alluvial", value: "Alluvial" }, { label: "Black Soil", value: "Black" }, { label: "Red Soil", value: "Red" }, { label: "Laterite", value: "Laterite" },
];
const seasonOptions = [
  { label: "Kharif", value: "Kharif" }, { label: "Rabi", value: "Rabi" }, { label: "Zaid", value: "Zaid" },
];
const nitrogenOptions = [
  { label: "0-25 (Low)", value: 12.5 }, { label: "25-50 (Medium)", value: 37.5 }, { label: "50-75 (High)", value: 62.5 }, { label: "75+ (Very High)", value: 87.5 },
];
const tempOptions = [
  { label: "15-20 °C", value: 17.5 }, { label: "20-25 °C", value: 22.5 }, { label: "25-30 °C", value: 27.5 }, { label: "30-35 °C", value: 32.5 },
];
const humidityOptions = [
  { label: "40-50 %", value: 45 }, { label: "50-60 %", value: 55 }, { label: "60-70 %", value: 65 }, { label: "70-80 %", value: 75 },
];
const rainfallOptions = [
  { label: "50-100 mm", value: 75 }, { label: "100-150 mm", value: 125 }, { label: "150-200 mm", value: 175 }, { label: "200+ mm", value: 225 },
];
const phOptions = [
  { label: "5.5 - 6.0", value: 5.75 }, { label: "6.0 - 6.5", value: 6.25 }, { label: "6.5 - 7.0", value: 6.75 }, { label: "7.0 - 7.5", value: 7.25 }, { label: "7.5 - 8.0", value: 7.75 },
];

const statesList = Object.keys(locationData).map((s) => ({ label: s, value: s }));
const getDistricts = (state: string) =>
  locationData[state] ? Object.keys(locationData[state]).map((d) => ({ label: d, value: d })) : [];
const getMandals = (state: string, district: string) =>
  locationData[state]?.[district] ? locationData[state][district].map((m) => ({ label: m, value: m })) : [];

const SmartInput = ({
  label,
  value,
  onChange,
  options,
  type = "text",
  placeholder = "Enter value",
}: {
  label: string;
  value: any;
  onChange: (val: any) => void;
  options: { label: string; value: any }[];
  type?: string;
  placeholder?: string;
}) => {
  const [isManual, setIsManual] = useState(false);
  const inputId = `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const isValueInOptions =
    value !== "" && options.some((o) => String(o.value).toLowerCase() === String(value).toLowerCase());
  const showWarning = isManual && value !== "" && type === "text" && !isValueInOptions;

  return (
    <div className="space-y-2 p-3.5 border border-border rounded-lg bg-background">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={inputId} className="font-medium text-foreground text-xs">
          {label}
        </Label>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">Custom</span>
          <Switch
            checked={isManual}
            onCheckedChange={setIsManual}
            aria-label={`Use custom input for ${label}`}
            className="scale-75 origin-right"
          />
        </div>
      </div>
      {isManual ? (
        <Input
          id={inputId}
          type={type}
          step={type === "number" ? "any" : undefined}
          value={value === "" ? "" : value}
          onChange={(e) => {
            const str = e.target.value;
            if (str === "") {
              onChange("");
              return;
            }
            const val = type === "number" ? parseFloat(str) : str;
            onChange(val);
          }}
          placeholder={placeholder}
          className="bg-card h-9 text-sm tabular-nums"
        />
      ) : (
        <select
          id={inputId}
          className="flex h-9 w-full rounded-lg border border-input bg-card px-3 py-1.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={value}
          onChange={(e) => {
            const val = type === "number" ? parseFloat(e.target.value) : e.target.value;
            onChange(val);
          }}
        >
          <option value="" disabled>Select option</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      )}
      {showWarning && (
        <p className="text-[11px] text-agri-amber flex items-center gap-1">
          <AlertTriangle className="w-3 h-3 shrink-0" strokeWidth={1.5} /> Unlisted value
        </p>
      )}
    </div>
  );
};

const CropGuidance = () => {
  const [activeTab, setActiveTab] = useState("recommendation");

  const tabs = [
    { id: "recommendation", label: "Crop recommendation", icon: Sprout },
    { id: "soil", label: "Soil analysis", icon: TestTube },
    { id: "profit", label: "Profit estimation", icon: Coins },
    { id: "market", label: "Market strategy", icon: TrendingUp },
    { id: "chat", label: "Advisory chat", icon: MessageSquare },
  ];

  return (
    <div className="animate-fade-in space-y-6">
      <div className="pb-5 border-b border-border">
        <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
          Crop Guidance
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Plan crop selection, soil nutrient needs, profit margins, and storage timing using your field inputs.
        </p>
      </div>

      <div className="flex border-b border-border overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors duration-150 whitespace-nowrap ${
              activeTab === t.id
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <t.icon className={`w-4 h-4 shrink-0 ${activeTab === t.id ? "text-primary" : ""}`} strokeWidth={1.5} />
            {t.label}
          </button>
        ))}
      </div>

      <div className="max-w-4xl">
        {activeTab === "recommendation" && <TabRecommendation />}
        {activeTab === "soil" && <TabSoilAnalysis />}
        {activeTab === "profit" && <TabProfitEstimation />}
        {activeTab === "market" && <TabMarketStrategy />}
        {activeTab === "chat" && <TabChat />}
      </div>
    </div>
  );
};

export default CropGuidance;

const TabRecommendation = () => {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);

  const [form, setForm] = useState({
    state: "Andhra Pradesh",
    district: "Kurnool",
    mandal: "Adoni",
    soil_type: "Loamy",
    season: "Kharif",
    ph: 6.25,
    nitrogen: 37.5,
    phosphorus: 37.5,
    potassium: 37.5,
    temperature: 27.5,
    humidity: 65,
    rainfall: 125,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors = [];
    if (isNaN(Number(form.ph))) errors.push("pH");
    if (isNaN(Number(form.nitrogen))) errors.push("Nitrogen");
    if (isNaN(Number(form.phosphorus))) errors.push("Phosphorus");
    if (isNaN(Number(form.potassium))) errors.push("Potassium");
    if (isNaN(Number(form.temperature))) errors.push("Temperature");
    if (isNaN(Number(form.humidity))) errors.push("Humidity");
    if (isNaN(Number(form.rainfall))) errors.push("Rainfall");

    if (errors.length > 0) {
      toast.error(`Invalid numbers in: ${errors.join(", ")}`);
      return;
    }

    setLoading(true);
    setResult(null);
    try {
      const payload = {
        ...form,
        ph: Number(form.ph),
        nitrogen: Number(form.nitrogen),
        phosphorus: Number(form.phosphorus),
        potassium: Number(form.potassium),
        temperature: Number(form.temperature),
        humidity: Number(form.humidity),
        rainfall: Number(form.rainfall),
      };

      const res = await fetchWithTimeout(`${API_BASE}/recommend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("API request failed");
      const data = await res.json();
      setResult(data);
      toast.success("Recommendation generated");
    } catch (err: any) {
      toast.error(err.message || "Failed to connect to recommendation service");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader className="border-b border-border pb-5">
        <CardTitle>Crop recommendation</CardTitle>
        <CardDescription>Select presets or switch any field to custom lab values</CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-foreground">Location</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <SmartInput label="State" value={form.state} onChange={(v) => setForm({ ...form, state: v, district: "", mandal: "" })} options={statesList} placeholder="Andhra Pradesh" />
              <SmartInput label="District" value={form.district} onChange={(v) => setForm({ ...form, district: v, mandal: "" })} options={getDistricts(form.state)} placeholder="Kurnool" />
              <SmartInput label="Mandal" value={form.mandal} onChange={(v) => setForm({ ...form, mandal: v })} options={getMandals(form.state, form.district)} placeholder="Adoni" />
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-border">
            <h3 className="text-sm font-medium text-foreground">Soil and NPK nutrients</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              <SmartInput label="Soil type" value={form.soil_type} onChange={(v) => setForm({ ...form, soil_type: v })} options={soilOptions} placeholder="Black" />
              <SmartInput label="pH level" value={form.ph} onChange={(v) => setForm({ ...form, ph: v })} options={phOptions} type="number" placeholder="6.5" />
              <SmartInput label="Nitrogen (N)" value={form.nitrogen} onChange={(v) => setForm({ ...form, nitrogen: v })} options={nitrogenOptions} type="number" placeholder="45" />
              <SmartInput label="Phosphorus (P)" value={form.phosphorus} onChange={(v) => setForm({ ...form, phosphorus: v })} options={nitrogenOptions} type="number" placeholder="20" />
              <SmartInput label="Potassium (K)" value={form.potassium} onChange={(v) => setForm({ ...form, potassium: v })} options={nitrogenOptions} type="number" placeholder="30" />
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-border">
            <h3 className="text-sm font-medium text-foreground">Climate</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              <SmartInput label="Season" value={form.season} onChange={(v) => setForm({ ...form, season: v })} options={seasonOptions} placeholder="Kharif" />
              <SmartInput label="Temperature (°C)" value={form.temperature} onChange={(v) => setForm({ ...form, temperature: v })} options={tempOptions} type="number" placeholder="28.5" />
              <SmartInput label="Humidity (%)" value={form.humidity} onChange={(v) => setForm({ ...form, humidity: v })} options={humidityOptions} type="number" placeholder="60" />
              <SmartInput label="Rainfall (mm)" value={form.rainfall} onChange={(v) => setForm({ ...form, rainfall: v })} options={rainfallOptions} type="number" placeholder="150" />
            </div>
          </div>

          <Button type="submit" disabled={loading} className="w-full h-11">
            {loading ? <AgriLoaderIcon variant="seed" size="xs" /> : null}
            {loading ? "Preparing crop recommendations..." : "Generate recommendation"}
          </Button>
        </form>

        {result && (
          <div className="mt-6 p-5 bg-background rounded-xl border border-primary/30 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle className="w-5 h-5 text-primary shrink-0" strokeWidth={1.5} />
                <h3 className="text-xl font-medium text-foreground">Recommended: {result.recommended_crop}</h3>
              </div>
              <span className="meta-mono text-xs text-primary">
                Confidence {(result.confidence_score * 100).toFixed(1)}%
              </span>
            </div>
            <div className="pt-3 border-t border-border">
              {result.ai_explanation && result.ai_explanation.includes("AI explanation temporarily unavailable") ? (
                <div className="p-3.5 bg-agri-amber/10 text-foreground rounded-lg flex items-start gap-2.5 border border-agri-amber/30">
                  <AlertTriangle className="w-4 h-4 text-agri-amber shrink-0 mt-0.5" strokeWidth={1.5} />
                  <div className="flex-1 text-xs">
                    <p className="font-medium">Explanation unavailable</p>
                    <p className="text-muted-foreground mt-1">{result.ai_explanation}</p>
                    <Button variant="outline" size="sm" className="mt-3 h-8" onClick={(e) => { e.preventDefault(); handleSubmit(e as unknown as React.FormEvent); }}>
                      Retry explanation
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-sm leading-relaxed text-muted-foreground whitespace-pre-wrap">{result.ai_explanation}</p>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

const TabSoilAnalysis = () => {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [form, setForm] = useState({
    state: "Andhra Pradesh",
    district: "Kurnool",
    mandal: "Adoni",
    soil_type: "Black",
    rainfall: 125,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isNaN(Number(form.rainfall))) {
      toast.error("Rainfall must be a valid number");
      return;
    }
    setLoading(true);
    try {
      const res = await fetchWithTimeout(`${API_BASE}/soil-analysis`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, region: `${form.district}, ${form.state}`, rainfall: Number(form.rainfall) }),
      });
      if (!res.ok) throw new Error("API request failed");
      setResult(await res.json());
      toast.success("Soil analysis complete");
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader className="border-b border-border pb-5">
        <CardTitle>Soil analysis</CardTitle>
        <CardDescription>Estimate soil nutrient profile and fertilizer needs</CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <SmartInput label="State" value={form.state} onChange={(v) => setForm({ ...form, state: v, district: "", mandal: "" })} options={statesList} placeholder="Andhra Pradesh" />
            <SmartInput label="District" value={form.district} onChange={(v) => setForm({ ...form, district: v, mandal: "" })} options={getDistricts(form.state)} placeholder="Kurnool" />
            <SmartInput label="Soil type" value={form.soil_type} onChange={(v) => setForm({ ...form, soil_type: v })} options={soilOptions} placeholder="Black" />
            <SmartInput label="Rainfall (mm)" value={form.rainfall} onChange={(v) => setForm({ ...form, rainfall: v })} options={rainfallOptions} type="number" placeholder="150" />
          </div>
          <Button type="submit" disabled={loading} className="w-full h-11">
            {loading ? (
              <>
                <AgriLoaderIcon variant="seed" size="xs" />
                Preparing crop recommendations...
              </>
            ) : (
              "Analyze soil"
            )}
          </Button>
        </form>

        {result && (
          <div className="mt-6 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: "Nitrogen", value: result.predicted_nitrogen },
                { label: "Phosphorus", value: result.predicted_phosphorus },
                { label: "Potassium", value: result.predicted_potassium },
                { label: "pH", value: result.predicted_ph },
              ].map((stat) => (
                <div key={stat.label} className="p-4 bg-background rounded-lg border border-border">
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                  <p className="text-xl font-medium tabular-nums text-foreground mt-1">{stat.value}</p>
                </div>
              ))}
            </div>
            <div className="p-4 border border-border bg-background rounded-lg space-y-1">
              <p className="text-xs font-medium text-foreground">Fertilizer recommendation</p>
              <p className="text-sm text-muted-foreground leading-relaxed">{result.fertilizer_recommendation}</p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

const TabProfitEstimation = () => {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [form, setForm] = useState({ crop_name: "Cotton", land_size: 2.5 });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetchWithTimeout(`${API_BASE}/profit-estimation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error("API request failed");
      setResult(await res.json());
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader className="border-b border-border pb-5">
        <CardTitle>Profit estimation</CardTitle>
        <CardDescription>Calculate projected harvest revenue, cost, and net margin</CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="profit-crop">Crop name</Label>
              <Input id="profit-crop" value={form.crop_name} onChange={(e) => setForm({ ...form, crop_name: e.target.value })} className="h-10" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="profit-size">Land size (acres)</Label>
              <Input id="profit-size" type="number" step="0.1" value={form.land_size} onChange={(e) => setForm({ ...form, land_size: parseFloat(e.target.value) })} className="h-10 tabular-nums" />
            </div>
          </div>
          <Button type="submit" disabled={loading} className="w-full h-11">
            {loading ? (
              <>
                <AgriLoaderIcon variant="wheat" size="xs" />
                Calculating estimated yield...
              </>
            ) : (
              "Calculate profit"
            )}
          </Button>
        </form>

        {result && (
          <div className="mt-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 bg-background rounded-lg border border-border">
                <p className="text-xs text-muted-foreground">Estimated revenue</p>
                <p className="text-xl font-medium tabular-nums text-foreground mt-1">₹{Number(result.expected_revenue).toLocaleString("en-IN")}</p>
              </div>
              <div className="p-4 bg-background rounded-lg border border-border">
                <p className="text-xs text-muted-foreground">Estimated cost</p>
                <p className="text-xl font-medium tabular-nums text-destructive mt-1">₹{Number(result.estimated_cost).toLocaleString("en-IN")}</p>
              </div>
              <div className="p-4 bg-background rounded-lg border border-primary/30">
                <p className="text-xs text-primary font-medium">Net profit</p>
                <p className="text-xl font-medium tabular-nums text-foreground mt-1">₹{Number(result.net_profit).toLocaleString("en-IN")}</p>
              </div>
            </div>
            <div className="p-4 bg-background rounded-lg flex items-start gap-2.5 border border-border">
              <Lightbulb className="w-4 h-4 text-agri-amber shrink-0 mt-0.5" strokeWidth={1.5} />
              <p className="text-sm text-muted-foreground leading-relaxed">
                <span className="text-foreground font-medium">Tip: </span>
                {result.strategic_tip}
              </p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

const TabMarketStrategy = () => {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [form, setForm] = useState({ crop_name: "Cotton", current_price: 65, storage_capacity_months: 3 });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetchWithTimeout(`${API_BASE}/market-strategy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error("API request failed");
      setResult(await res.json());
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader className="border-b border-border pb-5">
        <CardTitle>Market strategy</CardTitle>
        <CardDescription>Compare selling now against holding harvest in storage</CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="strat-crop">Crop name</Label>
              <Input id="strat-crop" value={form.crop_name} onChange={(e) => setForm({ ...form, crop_name: e.target.value })} className="h-10" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="strat-price">Current price (₹/kg)</Label>
              <Input id="strat-price" type="number" value={form.current_price} onChange={(e) => setForm({ ...form, current_price: parseFloat(e.target.value) })} className="h-10 tabular-nums" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="strat-months">Storage (months)</Label>
              <Input id="strat-months" type="number" value={form.storage_capacity_months} onChange={(e) => setForm({ ...form, storage_capacity_months: parseInt(e.target.value) })} className="h-10 tabular-nums" />
            </div>
          </div>
          <Button type="submit" disabled={loading} className="w-full h-11">
            {loading ? (
              <>
                <AgriLoaderIcon variant="market" size="xs" />
                Updating price information...
              </>
            ) : (
              "Evaluate strategy"
            )}
          </Button>
        </form>

        {result && (
          <div className="mt-6 border border-border rounded-xl overflow-hidden bg-background">
            <div className="px-5 py-3.5 flex items-center justify-between border-b border-border bg-surface-deep">
              <span className="text-xs font-medium text-muted-foreground">Recommended action</span>
              <Badge variant={result.recommendation === "store" ? "default" : "outline"} className="capitalize">
                {String(result.recommendation || "").replace(/_/g, " ")}
              </Badge>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-4 pb-4 border-b border-border text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Projected price</p>
                  <p className="text-lg font-medium tabular-nums text-foreground mt-0.5">₹{result.future_price_prediction.toFixed(2)}/kg</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Suggested hold</p>
                  <p className="text-lg font-medium tabular-nums text-foreground mt-0.5">{result.months_recommended} months</p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed">{result.reasoning}</p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

const TabChat = () => {
  const { isTelugu } = useLanguage();
  const [messages, setMessages] = useState<{ role: "user" | "bot"; text: string }[]>([
    {
      role: "bot",
      text: isTelugu
        ? "నమస్కారం! మీ వ్యవసాయ సందేహాలు లేదా పంట సమస్యలను అడగండి."
        : "Ask a question about crop planning, soil conditions, or pest control.",
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;

    const userMsg = input.trim();
    setInput("");
    setMessages((prev) => [...prev, { role: "user", text: userMsg }]);
    setLoading(true);

    const outgoingMsg = isTelugu
      ? `${userMsg} (దయచేసి రైతులకు సులభంగా అర్థమయ్యే విధంగా సరళమైన తెలుగులో సమాధానం ఇవ్వండి)`
      : userMsg;

    try {
      const res = await fetchWithTimeout(`${API_BASE}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: outgoingMsg }),
      });
      if (!res.ok) throw new Error("API request failed");
      const data = await res.json();
      setMessages((prev) => [...prev, { role: "bot", text: data.response }]);
    } catch (err: any) {
      toast.error(err.message);
      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: isTelugu ? "సర్వర్ కనెక్ట్ చేయడంలో సమస్య ఏర్పడింది." : "Unable to reach the advisory service. Try again.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="h-[calc(100dvh-280px)] min-h-[420px] max-h-[640px] flex flex-col overflow-hidden">
      <CardHeader className="py-4 px-5 border-b border-border bg-surface-deep">
        <CardTitle className="text-sm font-medium">Advisory chat</CardTitle>
        <CardDescription className="text-xs">Ask crop planning questions in English or Telugu</CardDescription>
      </CardHeader>
      <CardContent className="flex-1 flex flex-col p-0 overflow-hidden bg-background">
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[88%] sm:max-w-[78%] px-4 py-2.5 rounded-xl text-sm break-words ${
                  m.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "bg-card border border-border text-foreground"
                }`}
              >
                <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="bg-card border border-border px-4 py-2.5 rounded-xl text-xs text-muted-foreground">
                <AgriLoader variant="chat" size="sm" iconClassName="text-primary" label="AgroSmart AI is thinking..." />
              </div>
            </div>
          )}
        </div>

        <form onSubmit={handleSend} className="p-3 sm:p-4 border-t border-border flex items-center gap-2.5 bg-card">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label="Type your message"
            placeholder="Type a question"
            className="flex-1 bg-background h-11 text-sm"
          />
          <Button type="submit" disabled={loading || !input.trim()} size="icon" aria-label="Send message" className="h-11 w-11 shrink-0">
            <Send className="w-4 h-4" strokeWidth={1.5} />
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};
