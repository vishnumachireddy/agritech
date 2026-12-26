import { useState } from "react";
import {
  Calendar,
  MapPin,
  Sprout,
  Droplets,
  ShieldCheck,
  Wheat,
  Sun,
  Activity,
  AlertCircle,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

interface TimelineStage {
  id: number;
  title: string;
  durationDays: number;
  icon: React.ElementType;
  actions: string[];
  fertilizer: string;
  irrigation: string;
  risks: string[];
}

const CROPS = [
  { id: "tomato", name: "Tomato (Hybrid)", region: "Southern Plateau" },
  { id: "rice", name: "Rice (Short Grain)", region: "Coastal Delta" },
  { id: "cotton", name: "Cotton (Bt)", region: "Semi-Arid Central" },
  { id: "wheat", name: "Wheat (Winter)", region: "Northern Plains" },
];

const STAGES_TEMPLATE: TimelineStage[] = [
  {
    id: 1,
    title: "Seed sowing",
    durationDays: 5,
    icon: Sprout,
    actions: ["Soil preparation", "Seed treatment", "Depth check"],
    fertilizer: "Basal application of NPK (12:32:16)",
    irrigation: "Light pre-sowing irrigation",
    risks: ["Soil-borne pests", "Early moisture stress"],
  },
  {
    id: 2,
    title: "Germination",
    durationDays: 10,
    icon: Activity,
    actions: ["Emergence monitoring", "Soil crust breaking"],
    fertilizer: "No top-dress required",
    irrigation: "Frequent light watering",
    risks: ["Seed rotting", "Low germination rate"],
  },
  {
    id: 3,
    title: "Vegetative growth",
    durationDays: 25,
    icon: Activity,
    actions: ["Weeding", "Inter-cultivation", "Thinning"],
    fertilizer: "Urea top-dressing (45 days post-sowing)",
    irrigation: "Alternate-day furrow irrigation",
    risks: ["Aphid attack", "Nutrient deficiency"],
  },
  {
    id: 4,
    title: "Flowering",
    durationDays: 20,
    icon: Sun,
    actions: ["Nipping", "Pest scouting", "Flower retention"],
    fertilizer: "Muriate of potash (MOP)",
    irrigation: "Maintain steady soil moisture",
    risks: ["Heat wave stress", "Early bollworm larvae"],
  },
  {
    id: 5,
    title: "Fruit development",
    durationDays: 30,
    icon: Droplets,
    actions: ["Staking support", "Nutrient spraying"],
    fertilizer: "Boron and calcium foliar spray",
    irrigation: "Critical irrigation window",
    risks: ["Fruit cracking", "Fungal infections"],
  },
  {
    id: 6,
    title: "Harvest",
    durationDays: 10,
    icon: Wheat,
    actions: ["Quality grading", "Sorting", "Post-harvest storage"],
    fertilizer: "Stop 15 days prior to harvest",
    irrigation: "Reduce irrigation gradually",
    risks: ["Excess rainfall", "Transit weight loss"],
  },
];

const AgriChrono = () => {
  const [selectedCrop, setSelectedCrop] = useState(CROPS[0].id);
  const [sowingDate, setSowingDate] = useState(new Date().toISOString().split("T")[0]);
  const [region, setRegion] = useState(CROPS[0].region);
  const [isActive, setIsActive] = useState(false);
  const [currentProgress, setCurrentProgress] = useState(0);

  const selectedCropLabel = CROPS.find((c) => c.id === selectedCrop)?.name || "Crop";

  const handleStart = () => {
    setIsActive(true);
    toast.success("Crop lifecycle schedule generated");
    setCurrentProgress(35);
  };

  const calculateDate = (daysFromStart: number) => {
    const date = new Date(sowingDate);
    date.setDate(date.getDate() + daysFromStart);
    return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  };

  const totalDays = STAGES_TEMPLATE.reduce((acc, s) => acc + s.durationDays, 0);

  return (
    <div className="animate-fade-in space-y-6">
      {/* Header */}
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            AgriChrono
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Stage-by-stage crop lifecycle schedule from sowing date to harvest.
          </p>
        </div>
        <span className="meta-mono text-xs text-muted-foreground">
          {totalDays}-day cycle template
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left panel: Configuration */}
        <div className="lg:col-span-4 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Schedule setup</CardTitle>
              <CardDescription>Choose a crop, sowing date, and growing region</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="chrono-crop">Crop</Label>
                <select
                  id="chrono-crop"
                  value={selectedCrop}
                  onChange={(e) => {
                    setSelectedCrop(e.target.value);
                    const found = CROPS.find((c) => c.id === e.target.value);
                    if (found) setRegion(found.region);
                  }}
                  className="w-full h-10 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {CROPS.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="chrono-date">Sowing date</Label>
                <div className="relative">
                  <Input
                    id="chrono-date"
                    type="date"
                    value={sowingDate}
                    onChange={(e) => setSowingDate(e.target.value)}
                    className="h-10 text-sm bg-background"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="chrono-region">Region</Label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
                  <Input
                    id="chrono-region"
                    type="text"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="Enter region"
                    className="h-10 pl-9 text-sm bg-background"
                  />
                </div>
              </div>

              <Button onClick={handleStart} className="w-full h-11">
                Generate schedule
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-agri-amber" strokeWidth={1.5} />
                Sample projected reminders
              </CardTitle>
              <CardDescription className="text-xs">Template checkpoints relative to sowing date</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {[
                { text: "Fertilizer application window", time: "Day 43", tone: "bg-agri-amber" },
                { text: "Preventive spray check", time: "Day 46", tone: "bg-agri-blue" },
                { text: "Monitor heat stress risk", time: "Day 50", tone: "bg-destructive" },
              ].map((alert) => (
                <div
                  key={alert.text}
                  className="flex items-start gap-3 p-3 bg-background rounded-lg border border-border"
                >
                  <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${alert.tone}`} />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">{alert.text}</p>
                    <p className="meta-mono text-[11px] text-muted-foreground mt-0.5">{alert.time} · projected</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Right panel: Timeline */}
        <div className="lg:col-span-8">
          {!isActive ? (
            <div className="rounded-xl border border-dashed border-input bg-card p-10 sm:p-16 text-center flex flex-col items-center justify-center min-h-[380px]">
              <Calendar className="w-8 h-8 text-muted-foreground/50 mb-3" strokeWidth={1.5} />
              <h2 className="text-base font-medium text-foreground">No schedule generated</h2>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                Select a crop and sowing date on the left, then generate a timeline to inspect stage milestones and input windows.
              </p>
            </div>
          ) : (
            <div className="space-y-5 animate-fade-in">
              <Card>
                <CardContent className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                  <div className="flex-1 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{selectedCropLabel} · {region}</span>
                      <span className="meta-mono font-medium text-foreground">{currentProgress}% (demo preview)</span>
                    </div>
                    <Progress value={currentProgress} className="h-2" />
                  </div>
                  <div className="flex items-center gap-6 sm:border-l sm:border-border sm:pl-6">
                    <div>
                      <p className="text-xs text-muted-foreground">Stage</p>
                      <Badge variant="default" className="mt-1">Vegetative</Badge>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Sowing to harvest</p>
                      <p className="meta-mono text-sm font-medium text-foreground mt-1">{totalDays} days</p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <div className="rounded-xl border border-border bg-card p-5 sm:p-6 card-shadow">
                <div className="space-y-0">
                  {STAGES_TEMPLATE.map((stage, idx) => {
                    const isCompleted = idx < 2;
                    const isCurrent = idx === 2;
                    const isLast = idx === STAGES_TEMPLATE.length - 1;
                    let startOffset = 0;
                    for (let i = 0; i < idx; i++) startOffset += STAGES_TEMPLATE[i].durationDays;

                    return (
                      <div key={stage.id} className="flex gap-4">
                        {/* Vertical rail */}
                        <div className="flex flex-col items-center shrink-0">
                          <div
                            className={`w-7 h-7 rounded-full border flex items-center justify-center ${
                              isCompleted
                                ? "bg-primary border-primary text-primary-foreground"
                                : isCurrent
                                ? "bg-card border-primary text-primary ring-4 ring-primary/10"
                                : "bg-background border-border text-muted-foreground"
                            }`}
                          >
                            {isCompleted ? (
                              <Check className="w-3.5 h-3.5" strokeWidth={2} />
                            ) : (
                              <span className="meta-mono text-[11px] font-medium">{stage.id}</span>
                            )}
                          </div>
                          {!isLast && (
                            <div className={`w-px flex-1 my-1 ${isCompleted ? "bg-primary/40" : "bg-border"}`} />
                          )}
                        </div>

                        {/* Stage body */}
                        <div className={`flex-1 min-w-0 ${isLast ? "pb-0" : "pb-6"}`}>
                          <div
                            className={`rounded-lg border p-4 ${
                              isCurrent ? "border-primary/40 bg-background" : "border-border bg-background/60"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                              <div className="flex items-center gap-2">
                                <stage.icon className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} />
                                <h3 className="text-sm font-medium text-foreground">{stage.title}</h3>
                                {isCurrent && <Badge variant="default">Current stage</Badge>}
                                {isCompleted && <ShieldCheck className="w-3.5 h-3.5 text-primary" strokeWidth={1.5} />}
                              </div>
                              <span className="meta-mono text-xs text-muted-foreground">
                                {calculateDate(startOffset)} · {stage.durationDays}d
                              </span>
                            </div>

                            <div className="flex flex-wrap gap-1.5 mb-3">
                              {stage.actions.map((act) => (
                                <Badge key={act} variant="secondary" className="font-normal">
                                  {act}
                                </Badge>
                              ))}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-border text-xs">
                              <div>
                                <p className="text-muted-foreground">Fertilizer</p>
                                <p className="text-foreground mt-0.5 leading-relaxed">{stage.fertilizer}</p>
                              </div>
                              <div>
                                <p className="text-muted-foreground">Irrigation</p>
                                <p className="text-foreground mt-0.5 leading-relaxed">{stage.irrigation}</p>
                              </div>
                              <div>
                                <p className="text-muted-foreground">Watch for</p>
                                <p className="text-foreground mt-0.5 leading-relaxed">{stage.risks.join(", ")}</p>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AgriChrono;
