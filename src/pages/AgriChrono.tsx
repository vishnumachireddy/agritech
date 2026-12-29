import React, { useState, useEffect, useMemo } from "react";
import {
  Calendar,
  MapPin,
  Sprout,
  AlertCircle,
  Clock,
  Droplets,
  ShieldCheck,
  Wheat,
  Sun,
  Activity,
  Zap,
  CheckCircle2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { contextService } from "@/services/voice/ContextService";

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

interface ComputedStage extends TimelineStage {
  startDay: number;
  endDay: number;
  startDate: string;
  endDate: string;
  status: "completed" | "current" | "upcoming";
}

const CROPS = [
  { id: "tomato", name: "Tomato (Hybrid)", region: "Southern Plateau", scale: 1.0 },
  { id: "rice", name: "Rice (Short Grain)", region: "Coastal Delta", scale: 1.2 },
  { id: "cotton", name: "Cotton (Bt)", region: "Semi-Arid Central", scale: 1.5 },
  { id: "wheat", name: "Wheat (Winter)", region: "Northern Plains", scale: 1.25 },
];

const STAGES_TEMPLATE: TimelineStage[] = [
  {
    id: 1,
    title: "Seed Sowing",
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
    icon: Zap,
    actions: ["Emergence monitoring", "Soil crust breaking"],
    fertilizer: "No top-dress required",
    irrigation: "Frequent misting / light watering",
    risks: ["Seed rotting", "Poor germination percentage"],
  },
  {
    id: 3,
    title: "Vegetative Growth",
    durationDays: 25,
    icon: Activity,
    actions: ["Weeding", "Inter-cultivation", "Thinning"],
    fertilizer: "Nitrogen top-dressing (split dose)",
    irrigation: "Alternate day furrow/drip irrigation",
    risks: ["Aphid attack", "Nutrient deficiency symptoms"],
  },
  {
    id: 4,
    title: "Flowering Stage",
    durationDays: 20,
    icon: Sun,
    actions: ["Nipping", "Pest scouting", "Flower retention"],
    fertilizer: "MOP (Muriate of Potash) application",
    irrigation: "Maintain consistent soil moisture",
    risks: ["Heat wave stress", "Bollworm / Early larvae"],
  },
  {
    id: 5,
    title: "Fruit Development",
    durationDays: 30,
    icon: Droplets,
    actions: ["Support / Staking", "Nutrient spraying"],
    fertilizer: "Boron & Calcium foliar spray",
    irrigation: "Critical irrigation needed",
    risks: ["Fruit cracking", "Fungal infections"],
  },
  {
    id: 6,
    title: "Harvest",
    durationDays: 10,
    icon: Wheat,
    actions: ["Quality grading", "Sorting", "Post-harvest storage"],
    fertilizer: "Withdrawal (Stop 15 days prior)",
    irrigation: "Reduce irrigation gradually",
    risks: ["Excess rainfall", "Weight loss during transit"],
  },
];

const formatDateIN = (baseIso: string, offsetDays: number): string => {
  const base = new Date(`${baseIso}T00:00:00`);
  if (Number.isNaN(base.getTime())) return baseIso;
  base.setDate(base.getDate() + offsetDays);
  return base.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

const formatIsoDate = (baseIso: string, offsetDays: number): string => {
  const base = new Date(`${baseIso}T00:00:00`);
  if (Number.isNaN(base.getTime())) return baseIso;
  base.setDate(base.getDate() + offsetDays);
  return base.toISOString().split("T")[0];
};

const AgriChrono = () => {
  const [selectedCrop, setSelectedCrop] = useState(CROPS[0].id);
  const [customCropName, setCustomCropName] = useState("");
  const [customDurationDays, setCustomDurationDays] = useState("100");
  const [sowingDate, setSowingDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [region, setRegion] = useState(CROPS[0].region);
  const [isActive, setIsActive] = useState(true);

  const cropObj = useMemo(() => {
    if (selectedCrop === "custom") {
      const days = Math.max(30, Number(customDurationDays) || 100);
      return {
        id: "custom",
        name: customCropName.trim() || "Custom Crop",
        region,
        scale: days / 100,
      };
    }
    return CROPS.find((c) => c.id === selectedCrop) || CROPS[0];
  }, [selectedCrop, customCropName, customDurationDays, region]);

  const schedule = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const sown = new Date(`${sowingDate}T00:00:00`);
    const validSown = Number.isNaN(sown.getTime()) ? today : sown;
    const rawElapsed = Math.floor((today.getTime() - validSown.getTime()) / (1000 * 60 * 60 * 24));
    const daysElapsed = Math.max(0, rawElapsed);

    let cursor = 0;
    const stages: ComputedStage[] = STAGES_TEMPLATE.map((stage) => {
      const scaledDuration = Math.max(3, Math.round(stage.durationDays * cropObj.scale));
      const startDay = cursor;
      const endDay = cursor + scaledDuration;
      cursor = endDay;

      let status: "completed" | "current" | "upcoming" = "upcoming";
      if (daysElapsed >= endDay) {
        status = "completed";
      } else if (daysElapsed >= startDay) {
        status = "current";
      }

      return {
        ...stage,
        durationDays: scaledDuration,
        startDay,
        endDay,
        startDate: formatDateIN(sowingDate, startDay),
        endDate: formatDateIN(sowingDate, endDay),
        status,
      };
    });

    const totalDurationDays = cursor;
    const currentProgress =
      rawElapsed < 0
        ? 0
        : Math.min(100, Math.max(0, Math.round((daysElapsed / Math.max(totalDurationDays, 1)) * 100)));
    const expectedHarvestDate = formatDateIN(sowingDate, totalDurationDays);
    const expectedHarvestIso = formatIsoDate(sowingDate, totalDurationDays);
    const daysRemaining = Math.max(0, totalDurationDays - daysElapsed);
    const activeStage =
      rawElapsed < 0
        ? null
        : stages.find((s) => s.status === "current") || stages[stages.length - 1];

    const upcomingActions = stages
      .filter((s) => s.status !== "completed")
      .slice(0, 3)
      .map((s) => ({
        title: `${s.title}: ${s.fertilizer}`,
        subtitle: `${s.startDate} • Day ${s.startDay + 1} (${Math.max(0, s.startDay - daysElapsed)} days away)`,
        severity: s.status === "current" ? "current" : "upcoming",
      }));

    return {
      rawElapsed,
      daysElapsed,
      daysRemaining,
      totalDurationDays,
      currentProgress,
      expectedHarvestDate,
      expectedHarvestIso,
      activeStage,
      stages,
      upcomingActions,
    };
  }, [cropObj, sowingDate]);

  useEffect(() => {
    contextService.setScreenData("agriChrono", {
      selectedCrop: cropObj.name,
      region,
      sowingDate,
      isActive,
      daysElapsed: schedule.rawElapsed < 0 ? 0 : schedule.daysElapsed,
      daysRemaining: schedule.daysRemaining,
      totalDurationDays: schedule.totalDurationDays,
      expectedHarvestDate: schedule.expectedHarvestDate,
      expectedHarvestIso: schedule.expectedHarvestIso,
      currentStage:
        schedule.rawElapsed < 0
          ? "Scheduled (Not Sown Yet)"
          : schedule.activeStage?.title || "Harvest Ready",
      currentProgress: schedule.currentProgress,
      stages: schedule.stages.map((s) => ({
        title: s.title,
        durationDays: s.durationDays,
        startDate: s.startDate,
        endDate: s.endDate,
        status: s.status,
      })),
      availableActions: ["select_crop", "set_sowing_date", "update_region"],
    });
  }, [cropObj.name, region, sowingDate, isActive, schedule]);

  const handleCropChange = (cropId: string) => {
    setSelectedCrop(cropId);
    const next = CROPS.find((c) => c.id === cropId);
    if (next) setRegion(next.region);
  };

  const handleGenerate = () => {
    setIsActive(true);
    toast.success(`Lifecycle timeline updated for ${cropObj.name}. Expected harvest: ${schedule.expectedHarvestDate}.`);
  };

  return (
    <div className="animate-fade-in space-y-4 pb-4">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold text-foreground">
              Crop Lifecycle Timeline
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Calculate stage dates, growth progress, and expected harvest from your actual sowing date.
            </p>
          </div>
        </div>
        <Badge variant="outline" className="w-fit text-xs bg-accent/60 border-primary/20 text-primary">
          Expected Harvest: {schedule.expectedHarvestDate}
        </Badge>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
        {/* Left Configuration Panel — sticky so no empty void appears underneath while scrolling stages */}
        <div className="lg:col-span-4 space-y-3 lg:sticky lg:top-[4.5rem] lg:self-start">
          <Card className="border-border card-shadow">
            <CardHeader className="pb-4">
              <CardTitle className="text-base flex items-center gap-2">
                <Activity className="w-4 h-4 text-primary" /> Field Configuration
              </CardTitle>
              <CardDescription className="text-xs">
                Update crop, sowing date, or region to recalculate your schedule.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">Crop Variety</label>
                {selectedCrop === "custom" ? (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="relative col-span-2">
                      <input
                        type="text"
                        autoFocus
                        value={customCropName}
                        onChange={(e) => setCustomCropName(e.target.value)}
                        placeholder="Enter crop name"
                        className="w-full h-10 bg-background border border-input rounded-lg px-3 pr-8 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                      <button
                        type="button"
                        onClick={() => handleCropChange(CROPS[0].id)}
                        title="Back to crop list"
                        aria-label="Back to crop list"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="number"
                      min="30"
                      max="365"
                      value={customDurationDays}
                      onChange={(e) => setCustomDurationDays(e.target.value)}
                      placeholder="Days"
                      title="Expected cycle duration in days"
                      className="h-10 bg-background border border-input rounded-lg px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                ) : (
                  <select
                    translate="no"
                    value={selectedCrop}
                    onChange={(e) => handleCropChange(e.target.value)}
                    className="notranslate w-full h-10 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    {CROPS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                    <option value="custom">Other (Enter manually)</option>
                  </select>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">Sowing Date</label>
                <div className="relative">
                  <input
                    type="date"
                    value={sowingDate}
                    onChange={(e) => setSowingDate(e.target.value)}
                    className="w-full h-10 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">Region</label>
                <div className="relative">
                  <input
                    type="text"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="Enter region..."
                    className="w-full h-10 bg-background border border-input rounded-lg pl-3 pr-9 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <MapPin className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                </div>
              </div>

              <Button onClick={handleGenerate} className="w-full h-10 font-medium">
                <Calendar className="w-4 h-4 mr-2" />
                Recalculate Timeline
              </Button>
            </CardContent>
          </Card>

          <Card className="border-border card-shadow">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                Upcoming Stage Actions
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {schedule.upcomingActions.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  All planned stages are complete. Ready for harvest and grading.
                </p>
              ) : (
                schedule.upcomingActions.map((act, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-lg border border-border bg-muted/40 space-y-1"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          act.severity === "current" ? "bg-primary" : "bg-amber-500"
                        }`}
                      />
                      <p className="text-xs font-medium text-foreground">{act.title}</p>
                    </div>
                    <p className="text-[11px] text-muted-foreground pl-4">{act.subtitle}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Timeline Panel */}
        <div className="lg:col-span-8 space-y-3.5">
          {!isActive ? (
            <Card className="border-dashed border-border">
              <CardContent className="py-10 text-center space-y-2">
                <Clock className="w-10 h-10 mx-auto text-muted-foreground/50" />
                <p className="text-base font-semibold text-foreground">Configure your sowing date</p>
                <p className="text-xs text-muted-foreground">
                  Select a crop and sowing date to view stage-by-stage growth and harvest dates.
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <Card className="border-border card-shadow">
                <CardContent className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex-1 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        Overall Growth Progress ({schedule.totalDurationDays}-day cycle)
                      </span>
                      <span className="text-lg font-display font-bold text-primary">
                        {schedule.currentProgress}%
                      </span>
                    </div>
                    <Progress value={schedule.currentProgress} className="h-2" />
                  </div>
                  <div className="grid grid-cols-3 gap-4 border-t md:border-t-0 md:border-l border-border pt-3 md:pt-0 md:pl-5 text-center">
                    <div>
                      <p className="text-[11px] text-muted-foreground">Current Stage</p>
                      <p className="text-xs font-semibold text-foreground mt-0.5">
                        {schedule.rawElapsed < 0
                          ? "Upcoming"
                          : schedule.activeStage?.title || "Complete"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">Days Sown</p>
                      <p className="text-sm font-bold text-foreground mt-0.5">
                        {schedule.rawElapsed < 0 ? 0 : schedule.daysElapsed}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">To Harvest</p>
                      <p className="text-sm font-bold text-primary mt-0.5">
                        {schedule.daysRemaining}d
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-stretch">
                {schedule.stages.map((stage) => {
                  const Icon = stage.icon;
                  const isCompleted = stage.status === "completed";
                  const isCurrent = stage.status === "current";
                  return (
                    <Card
                      key={stage.id}
                      className={`border transition-colors flex flex-col ${
                        isCurrent
                          ? "border-primary bg-primary/5 card-shadow-hover"
                          : isCompleted
                          ? "border-border bg-card"
                          : "border-border bg-muted/20"
                      }`}
                    >
                      <CardContent className="p-3.5 space-y-2.5 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                isCurrent
                                  ? "bg-primary text-primary-foreground"
                                  : isCompleted
                                  ? "bg-primary/15 text-primary"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </div>
                            <div>
                              <h3 className="text-sm font-semibold text-foreground">
                                {stage.id}. {stage.title}
                              </h3>
                              <p className="text-[11px] text-muted-foreground">
                                {stage.startDate} – {stage.endDate} ({stage.durationDays} days)
                              </p>
                            </div>
                          </div>
                          <Badge
                            variant={isCurrent ? "default" : isCompleted ? "secondary" : "outline"}
                            className="text-[11px] capitalize"
                          >
                            {isCompleted ? (
                              <span className="inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" /> Completed
                              </span>
                            ) : isCurrent ? (
                              "Current Stage"
                            ) : (
                              "Upcoming"
                            )}
                          </Badge>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/70 text-xs">
                          <div>
                            <p className="text-[11px] font-medium text-muted-foreground mb-0.5">
                              Nutrient Guidance
                            </p>
                            <p className="text-foreground">{stage.fertilizer}</p>
                          </div>
                          <div>
                            <p className="text-[11px] font-medium text-muted-foreground mb-0.5">
                              Irrigation Guidance
                            </p>
                            <p className="text-foreground">{stage.irrigation}</p>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {stage.actions.map((act) => (
                            <Badge key={act} variant="outline" className="text-[11px] font-normal bg-background">
                              {act}
                            </Badge>
                          ))}
                          {stage.risks.map((risk) => (
                            <Badge
                              key={risk}
                              variant="outline"
                              className="text-[11px] font-normal border-amber-500/40 text-amber-700 dark:text-amber-300"
                            >
                              Risk: {risk}
                            </Badge>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 text-xs text-muted-foreground pt-1">
                <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
                <span>
                  Dates are calculated deterministically from your sowing date ({sowingDate}) and crop duration model ({cropObj.name}).
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AgriChrono;
