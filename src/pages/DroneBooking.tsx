import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  History,
  MapPin,
  Phone,
  Plane,
  RefreshCw,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { AgriLoader, AgriLoaderIcon } from "@/components/ui/agri-loader";
import { API_BASE } from "@/config";
import { contextService } from "@/services/voice/ContextService";

interface Provider {
  id: string;
  provider_name: string;
  service_type: string;
  phone: string;
  rate_per_acre: number;
  service_region: string;
  is_available: boolean;
  rating: number;
}

interface SprayBooking {
  id: string;
  booking_id: string;
  spray_type: string;
  crop: string;
  field_area: number;
  area_unit: string;
  booking_date: string;
  preferred_time: string;
  field_location: string;
  additional_notes?: string;
  rejection_reason?: string;
  cancellation_reason?: string;
  provider_id: string;
  provider_name: string;
  provider_phone: string;
  provider_rate: number;
  estimated_cost: number;
  status: string;
  created_at: string;
}

const getTodayKolkataString = () => {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    });
    return formatter.format(new Date());
  } catch {
    return new Date().toISOString().split("T")[0];
  }
};

const getStatusBadge = (status: string) => {
  switch (status?.toUpperCase()) {
    case "PENDING":
      return <Badge className="bg-amber-500/15 text-amber-600 border-amber-500/30 gap-1"><Clock className="w-3 h-3" /> PENDING PROVIDER ACCEPTANCE</Badge>;
    case "ACCEPTED":
      return <Badge className="bg-blue-500/15 text-blue-600 border-blue-500/30 gap-1"><CheckCircle2 className="w-3 h-3" /> ACCEPTED BY PROVIDER</Badge>;
    case "SCHEDULED":
      return <Badge className="bg-indigo-500/15 text-indigo-600 border-indigo-500/30 gap-1"><Calendar className="w-3 h-3" /> CREW SCHEDULED</Badge>;
    case "IN_PROGRESS":
      return <Badge className="bg-purple-500/15 text-purple-600 border-purple-500/30 gap-1 animate-pulse"><Plane className="w-3 h-3" /> SPRAYING IN PROGRESS</Badge>;
    case "COMPLETED":
      return <Badge className="bg-emerald-500/15 text-emerald-600 border-emerald-500/30 gap-1"><CheckCircle2 className="w-3 h-3" /> SPRAYING COMPLETED ✓</Badge>;
    case "REJECTED":
      return <Badge className="bg-destructive/15 text-destructive border-destructive/30 gap-1"><XCircle className="w-3 h-3" /> REJECTED BY PROVIDER</Badge>;
    case "CANCELLED":
      return <Badge variant="outline" className="gap-1"><XCircle className="w-3 h-3" /> CANCELLED</Badge>;
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
};

const DroneBooking = () => {
  const { user } = useAuth();
  const todayDateStr = getTodayKolkataString();
  const [allProviders, setAllProviders] = useState<Provider[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [bookings, setBookings] = useState<SprayBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form Fields - Default to today or tomorrow
  const [sprayType, setSprayType] = useState("Drone Spray");
  const [crop, setCrop] = useState("Organic Sona Masoori Rice");
  const [fieldArea, setFieldArea] = useState("3.5");
  const [bookingDate, setBookingDate] = useState(todayDateStr);
  const [preferredTime, setPreferredTime] = useState("Morning (07:00 AM - 10:00 AM)");
  const [contactNumber, setContactNumber] = useState("+91 9876543210");
  const [fieldLocation, setFieldLocation] = useState("Kurnool, Andhra Pradesh");
  const [additionalNotes, setAdditionalNotes] = useState("");
  const [selectedProviderId, setSelectedProviderId] = useState("");

  const selectedProvider = providers.find((p) => p.id === selectedProviderId);
  const estimatedCost = selectedProvider && parseFloat(fieldArea) > 0
    ? roundTwoDecimals(parseFloat(fieldArea) * selectedProvider.rate_per_acre)
    : 0;

  function roundTwoDecimals(val: number) {
    return Math.round(val * 100) / 100;
  }

  const fetchData = async () => {
    setApiError(null);
    const errors: string[] = [];
    try {
      const token = localStorage.getItem("agri_token") || localStorage.getItem("access_token");
      const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      // 1. Fetch ALL spray providers (Drone + Pump) so UI filters accurately and voice sees every operator
      let loadedProviders: Provider[] = [];
      try {
        const providersRes = await fetch(`${API_BASE}/spray-providers`, { headers: authHeaders });
        if (!providersRes.ok) {
          throw new Error(`Providers HTTP ${providersRes.status}`);
        }
        const rawProviders = await providersRes.json();
        loadedProviders = Array.isArray(rawProviders) ? rawProviders : [];
      } catch (pErr: any) {
        errors.push(`Could not load spray providers (${pErr?.message || "network error"}).`);
      }

      setAllProviders(loadedProviders);
      const serviceTypeFilter = sprayType === "Drone Spray" ? "Drone" : "Pump";
      const filteredProviders = loadedProviders.filter((p) =>
        String(p.service_type || "").toLowerCase().includes(serviceTypeFilter.toLowerCase())
      );
      setProviders(filteredProviders);
      if (filteredProviders.length > 0 && !filteredProviders.some((p) => p.id === selectedProviderId)) {
        setSelectedProviderId(filteredProviders[0].id);
      } else if (filteredProviders.length === 0) {
        setSelectedProviderId("");
      }

      // 2. Fetch Farmer Bookings
      try {
        const farmerId = user?.id;
        if (!farmerId) {
          setBookings([]);
        } else {
          const bookingsRes = await fetch(`${API_BASE}/drone-bookings?farmer_id=${encodeURIComponent(farmerId)}`, { headers: authHeaders });
          if (!bookingsRes.ok) {
            throw new Error(`Bookings HTTP ${bookingsRes.status}`);
          }
          const bookingsList = await bookingsRes.json();
          setBookings(Array.isArray(bookingsList) ? bookingsList : []);
        }
      } catch (bErr: any) {
        errors.push(`Could not load your bookings (${bErr?.message || "network error"}).`);
      }

      if (errors.length > 0) {
        setApiError(errors.join(" "));
      }
    } catch (err: any) {
      console.error("fetchData error in DroneBooking:", err);
      setApiError(err?.message || "Failed to load spraying data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      if (user.phone || user.phone_number) {
        setContactNumber(user.phone || user.phone_number);
      }
      if (user.region || user.address) {
        setFieldLocation(user.region || user.address);
      }
      if (user.primary_crop || user.primary_crops) {
        setCrop(user.primary_crop || user.primary_crops);
      }
      if (user.land_area || user.total_land_area) {
        setFieldArea(String(user.land_area || user.total_land_area));
      }
    }
  }, [user]);

  useEffect(() => {
    fetchData();

    // Listen to unified realtime DB events
    const handleDbChange = (event: any) => {
      const table = event?.detail?.table;
      if (table === "drone_bookings" || table === "spray_providers") {
        fetchData();
      }
    };

    const handleVoiceRefresh = () => {
      fetchData();
    };

    const handleVoiceFill = (event: any) => {
      const d = event?.detail || {};
      if (d.spray_type) setSprayType(d.spray_type);
      if (d.crop) setCrop(d.crop);
      if (d.field_area) setFieldArea(String(d.field_area));
      if (d.booking_date) setBookingDate(d.booking_date);
      if (d.preferred_time) setPreferredTime(d.preferred_time);
      if (d.field_location) setFieldLocation(d.field_location);
      if (d.provider_id) setSelectedProviderId(d.provider_id);
      if (d.additional_notes) setAdditionalNotes(d.additional_notes);
    };

    window.addEventListener("supabase_db_change", handleDbChange);
    window.addEventListener("agrosmart_voice_refresh", handleVoiceRefresh);
    window.addEventListener("agrosmart_voice_fill_booking", handleVoiceFill);
    return () => {
      window.removeEventListener("supabase_db_change", handleDbChange);
      window.removeEventListener("agrosmart_voice_refresh", handleVoiceRefresh);
      window.removeEventListener("agrosmart_voice_fill_booking", handleVoiceFill);
    };
  }, [user, sprayType]);

  // Publish live providers, bookings, rejected reasons, and form state for Voice Assistant screen access
  useEffect(() => {
    const pendingCount = bookings.filter((b) => b.status?.toUpperCase() === "PENDING").length;
    const completedCount = bookings.filter((b) => b.status?.toUpperCase() === "COMPLETED").length;
    const rejectedRecords = bookings.filter((b) =>
      ["REJECTED", "CANCELLED"].includes(String(b.status || "").toUpperCase())
    );
    contextService.setScreenData("droneBooking", {
      bookings,
      allRecords: bookings,
      visibleRecords: providers,
      providers,
      allProviders,
      rejectedRecords,
      pendingCount,
      completedCount,
      rejectedCount: rejectedRecords.length,
      sprayType,
      crop,
      fieldArea,
      bookingDate,
      preferredTime,
      fieldLocation,
      estimatedCost,
      selectedItem: selectedProvider || null,
      selectedProviderName: selectedProvider?.provider_name || null,
      filters: { sprayType },
      availableActions: ["list_drones", "compare_drones", "book_drone", "cancel_booking", "open_history"],
      apiError,
    });
  }, [
    bookings,
    providers,
    allProviders,
    sprayType,
    crop,
    fieldArea,
    bookingDate,
    preferredTime,
    fieldLocation,
    estimatedCost,
    selectedProvider,
    apiError,
  ]);

  const handleSubmitBooking = async () => {
    const resolvedCrop = crop === "__manual__" ? "" : crop.trim();
    if (!resolvedCrop) {
      toast.error("Please enter or select a crop name");
      return;
    }
    if (!fieldArea || parseFloat(fieldArea) <= 0) {
      toast.error("Please enter a valid field area (> 0)");
      return;
    }
    if (!selectedProviderId) {
      toast.error("Please select a spray service provider");
      return;
    }
    if (!contactNumber || contactNumber.length < 10) {
      toast.error("Please provide a valid contact number");
      return;
    }
    if (!bookingDate || bookingDate < todayDateStr) {
      toast.error(`Booking date cannot be in the past. Please select today (${todayDateStr}) or a future date.`);
      return;
    }

    setSubmitting(true);
    try {
      const token = localStorage.getItem("agri_token") || localStorage.getItem("access_token");
      if (!token) {
        toast.error("Please log in to submit a spray booking.");
        setSubmitting(false);
        return;
      }
      const res = await fetch(`${API_BASE}/drone-bookings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          spray_type: sprayType,
          crop: resolvedCrop,
          field_area: parseFloat(fieldArea),
          area_unit: "Acres",
          booking_date: bookingDate,
          preferred_time: preferredTime,
          farmer_contact: contactNumber,
          field_location: fieldLocation,
          additional_notes: additionalNotes,
          provider_id: selectedProviderId,
          farmer_id: user?.id,
          farmer_name: user?.full_name || user?.user_metadata?.full_name || user?.name || "Farmer",
          farmer_email: user?.email || ""
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || "Failed to create booking");
      }

      toast.success("Spray service booking confirmed. Provider notified.");
      setAdditionalNotes("");
      fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to submit booking");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <AgriLoader variant="plant" size="lg" layout="stack" label="Loading Spraying Module..." />
      </div>
    );
  }

  const latestBooking = bookings[0] || null;

  return (
    <div className="space-y-6 animate-fade-in min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Plane className="w-6 h-6 text-primary flex-shrink-0" />
            <h1 className="text-xl sm:text-2xl font-display font-bold text-foreground">Drone & Pump Spray Booking</h1>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground">Book precision aerial drones or heavy motorized pumps with live status updates</p>
        </div>

        <Button asChild variant="outline" size="sm" className="self-start sm:self-auto shrink-0 gap-2">
          <Link to="/farmer/spray-booking/history">
            <History className="w-4 h-4" />
            <span>Booking History</span>
            <Badge variant="secondary" className="px-1.5 py-0 text-xs">
              {bookings.length}
            </Badge>
          </Link>
        </Button>
      </div>

      {/* API error banner with Retry */}
      {apiError && (
        <div className="p-4 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{apiError}</span>
          </div>
          <Button size="sm" variant="outline" onClick={fetchData} className="self-start sm:self-auto shrink-0 gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10">
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </Button>
        </div>
      )}

      {/* Booking Form */}
      <Card className="w-full">
        <CardHeader>
          <CardTitle className="text-lg font-bold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" /> Create Spraying Request
          </CardTitle>
          <CardDescription>Fill in field specifications to receive instant backend cost estimates</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="spray_type">Spray Service Type *</Label>
              <Select value={sprayType} onValueChange={(val) => { setSprayType(val); setSelectedProviderId(""); }}>
                <SelectTrigger id="spray_type"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Drone Spray">🛸 Drone Aerial Spray</SelectItem>
                  <SelectItem value="Pump Spray">🚜 Motorized Heavy Pump Spray</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="crop">Crop Name *</Label>
              {(() => {
                const presetCrops = [
                  "Organic Sona Masoori Rice",
                  "Raw Cotton Bales",
                  "Sharbati Wheat",
                  "Hybrid Maize",
                  "Red Chili",
                  "Sugarcane",
                  "Tomato",
                  "Groundnut",
                ];
                const isCustom = crop === "__manual__" || (crop !== "" && !presetCrops.includes(crop));
                if (isCustom) {
                  return (
                    <div className="relative">
                      <Input
                        id="crop"
                        autoFocus
                        value={crop === "__manual__" ? "" : crop}
                        onChange={(e) => setCrop(e.target.value)}
                        placeholder="Enter crop name (e.g. Turmeric, Banana)"
                        required
                        className="pr-9"
                      />
                      <button
                        type="button"
                        onClick={() => setCrop(presetCrops[0])}
                        title="Back to crop list"
                        aria-label="Back to crop list"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  );
                }
                return (
                  <select
                    id="crop"
                    translate="no"
                    value={crop}
                    onChange={(e) => {
                      if (e.target.value === "__manual__") {
                        setCrop("__manual__");
                      } else {
                        setCrop(e.target.value);
                      }
                    }}
                    className="notranslate flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                  >
                    {presetCrops.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                    <option value="__manual__">Other (Enter manually)</option>
                  </select>
                );
              })()}
            </div>

            <div className="space-y-2">
              <Label htmlFor="field_area">Field Area (Acres) *</Label>
              <Input
                id="field_area"
                type="number"
                step="0.5"
                min="0.5"
                value={fieldArea}
                onChange={(e) => setFieldArea(e.target.value)}
                placeholder="e.g. 3.5"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="booking_date">Preferred Date *</Label>
              <Input
                id="booking_date"
                type="date"
                min={todayDateStr}
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                Valid from today ({todayDateStr}) onwards. Past dates are disabled.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="preferred_time">Time Slot *</Label>
              <Select value={preferredTime} onValueChange={setPreferredTime}>
                <SelectTrigger id="preferred_time"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Morning (07:00 AM - 10:00 AM)">Morning (07:00 AM - 10:00 AM)</SelectItem>
                  <SelectItem value="Mid-day (10:00 AM - 01:00 PM)">Mid-day (10:00 AM - 01:00 PM)</SelectItem>
                  <SelectItem value="Evening (03:00 PM - 06:00 PM)">Evening (03:00 PM - 06:00 PM)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="contact">Farmer Phone Number *</Label>
              <Input
                id="contact"
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
                placeholder="+91 9876543210"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="location">Field Location / Address *</Label>
              <Input
                id="location"
                value={fieldLocation}
                onChange={(e) => setFieldLocation(e.target.value)}
                placeholder="e.g. Kurnool Sector 4, Andhra Pradesh"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="notes">Additional Notes / Crop Disease Instructions</Label>
              <Textarea
                id="notes"
                rows={2}
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="e.g. Low altitude spraying required for leaf blight control..."
              />
            </div>
          </div>

          {/* Provider Selection */}
          <div className="space-y-2 pt-2">
            <Label className="font-bold text-foreground">Select Service Provider * ({providers.length})</Label>
            {providers.length === 0 ? (
              <div className="p-4 rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                No verified {sprayType === "Drone Spray" ? "drone" : "pump"} spray providers returned by the server yet.
              </div>
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {providers.map((p) => (
                <div
                  key={p.id}
                  onClick={() => setSelectedProviderId(p.id)}
                  className={`p-3 rounded-lg border cursor-pointer transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    selectedProviderId === p.id
                      ? "border-primary bg-primary/5 shadow-sm ring-1 ring-primary"
                      : "border-border hover:border-primary/50"
                  }`}
                >
                  <div>
                    <p className="font-semibold text-sm text-foreground">{p.provider_name}</p>
                    <p className="text-xs text-muted-foreground">
                      Service: <span className="font-medium text-foreground">{p.service_type}</span> • {p.service_region} • Rating: ★ {p.rating}
                    </p>
                  </div>
                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-start gap-1">
                    <p className="font-bold text-primary text-sm">₹{p.rate_per_acre} <span className="text-xs text-muted-foreground font-normal">/ acre</span></p>
                    <Badge variant="outline" className="text-[10px]">
                      {p.is_available === false ? "Unavailable" : "Verified Operator"}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
            )}
          </div>

          {/* Cost Summary Box */}
          <div className="pt-4 border-t border-border flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {selectedProvider ? (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                <span className="text-muted-foreground">
                  Field Area: <strong className="font-semibold text-foreground">{fieldArea} Acres</strong>
                </span>
                <span className="text-muted-foreground">
                  Operator Rate: <strong className="font-semibold text-foreground">₹{selectedProvider.rate_per_acre} / acre</strong>
                </span>
                <span className="text-muted-foreground">
                  Estimated Total Cost:{" "}
                  <strong className="text-xl font-display font-bold text-primary ml-1">
                    ₹{estimatedCost.toLocaleString("en-IN")}
                  </strong>
                </span>
              </div>
            ) : (
              <div className="text-xs text-muted-foreground">Select a service provider to preview estimated total.</div>
            )}

            <Button onClick={handleSubmitBooking} disabled={submitting} className="w-full lg:w-auto lg:min-w-[240px] gap-2 text-base font-semibold py-5">
              {submitting ? <AgriLoaderIcon variant="delivery" size="xs" /> : <CheckCircle2 className="w-5 h-5" />}
              {submitting ? "Processing Booking..." : "Confirm & Submit Booking"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Compact latest booking preview linking directly to booking history page */}
      {latestBooking && (
        <Card className="w-full bg-card border-border">
          <CardContent className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 min-w-0">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Latest Booking</p>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <span className="font-bold text-sm text-foreground">{latestBooking.crop}</span>
                  <span className="font-mono text-[11px] font-bold text-muted-foreground">{latestBooking.booking_id}</span>
                  {getStatusBadge(latestBooking.status)}
                </div>
              </div>
              <span className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-primary shrink-0" />
                {latestBooking.provider_name}
              </span>
              <span className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
                {latestBooking.field_location}
              </span>
              <span className="text-xs font-bold text-primary">
                {latestBooking.field_area} Acres · ₹{Number(latestBooking.estimated_cost || 0).toLocaleString("en-IN")}
              </span>
              {(latestBooking.rejection_reason || latestBooking.cancellation_reason) && (
                <span className="text-xs text-destructive bg-destructive/10 px-2.5 py-1 rounded border border-destructive/20">
                  {latestBooking.status?.toUpperCase() === "REJECTED" ? "Rejection reason: " : "Cancellation reason: "}
                  {latestBooking.rejection_reason || latestBooking.cancellation_reason}
                </span>
              )}
            </div>

            <Button asChild variant="outline" size="sm" className="self-start lg:self-auto shrink-0 gap-1.5">
              <Link to="/farmer/spray-booking/history">
                View All Bookings ({bookings.length})
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default DroneBooking;
