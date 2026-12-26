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
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  History,
  MapPin,
  Phone,
  Plane,
  Star,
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
      day: "2-digit",
    });
    return formatter.format(new Date());
  } catch {
    return new Date().toISOString().split("T")[0];
  }
};

const getStatusBadge = (status: string) => {
  switch (status?.toUpperCase()) {
    case "PENDING":
      return (
        <Badge variant="outline" className="border-agri-amber/40 text-agri-amber bg-agri-amber/10 gap-1">
          <Clock className="w-3 h-3" strokeWidth={1.5} /> Requested
        </Badge>
      );
    case "ACCEPTED":
      return (
        <Badge variant="outline" className="border-agri-blue/40 text-agri-blue bg-agri-blue/10 gap-1">
          <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> Accepted
        </Badge>
      );
    case "SCHEDULED":
      return (
        <Badge variant="secondary" className="gap-1">
          <Calendar className="w-3 h-3" strokeWidth={1.5} /> Scheduled
        </Badge>
      );
    case "IN_PROGRESS":
      return (
        <Badge variant="outline" className="border-agri-orange/40 text-agri-orange bg-agri-orange/10 gap-1">
          <Plane className="w-3 h-3" strokeWidth={1.5} /> In progress
        </Badge>
      );
    case "COMPLETED":
      return (
        <Badge variant="default" className="gap-1">
          <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> Completed
        </Badge>
      );
    case "REJECTED":
      return (
        <Badge variant="destructive" className="gap-1">
          <XCircle className="w-3 h-3" strokeWidth={1.5} /> Rejected
        </Badge>
      );
    case "CANCELLED":
      return (
        <Badge variant="outline" className="gap-1">
          <XCircle className="w-3 h-3" strokeWidth={1.5} /> Cancelled
        </Badge>
      );
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
};

const DroneBooking = () => {
  const { user } = useAuth();
  const todayDateStr = getTodayKolkataString();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [bookings, setBookings] = useState<SprayBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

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
  const estimatedCost =
    selectedProvider && parseFloat(fieldArea) > 0
      ? Math.round(parseFloat(fieldArea) * selectedProvider.rate_per_acre * 100) / 100
      : 0;

  const fetchData = async () => {
    try {
      const serviceTypeFilter = sprayType === "Drone Spray" ? "Drone" : "Pump";
      const providersRes = await fetch(`${API_BASE}/spray-providers?service_type=${serviceTypeFilter}`);
      let providerList: Provider[] = [];
      if (providersRes.ok) {
        providerList = await providersRes.json();
      }

      if (providerList.length === 0) {
        providerList = [
          {
            id: "provider-sp-101",
            provider_name: "AgriFly Precision Drones",
            service_type: "Drone",
            phone: "+91 98765 43210",
            rate_per_acre: 550.0,
            service_region: "Andhra Pradesh",
            is_available: true,
            rating: 4.9,
          },
          {
            id: "provider-sp-102",
            provider_name: "Kisan Motorized Heavy Spray Services",
            service_type: "Pump",
            phone: "+91 98123 45678",
            rate_per_acre: 350.0,
            service_region: "Andhra Pradesh",
            is_available: true,
            rating: 4.7,
          },
        ];
      }
      setProviders(providerList);
      if (providerList.length > 0 && !selectedProviderId) {
        setSelectedProviderId(providerList[0].id);
      }

      const farmerId = user?.id || "farmer-demo-1";
      const bookingsRes = await fetch(`${API_BASE}/drone-bookings?farmer_id=${farmerId}`);
      if (bookingsRes.ok) {
        const bookingsList = await bookingsRes.json();
        setBookings(Array.isArray(bookingsList) ? bookingsList : []);
      }
    } catch (err) {
      console.error("fetchData error in DroneBooking:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      if (user.phone || user.phone_number) setContactNumber(user.phone || user.phone_number);
      if (user.region || user.address) setFieldLocation(user.region || user.address);
      if (user.primary_crop || user.primary_crops) setCrop(user.primary_crop || user.primary_crops);
      if (user.land_area || user.total_land_area) setFieldArea(String(user.land_area || user.total_land_area));
    }
  }, [user]);

  useEffect(() => {
    fetchData();
    const handleDbChange = (event: any) => {
      const table = event?.detail?.table;
      if (table === "drone_bookings" || table === "spray_providers") fetchData();
    };
    window.addEventListener("supabase_db_change", handleDbChange);
    return () => window.removeEventListener("supabase_db_change", handleDbChange);
  }, [user, sprayType]);

  // Publish live booking form & status data for dynamic Voice Assistant screen access
  useEffect(() => {
    const pendingCount = bookings.filter((b) => b.status?.toUpperCase() === "PENDING").length;
    const completedCount = bookings.filter((b) => b.status?.toUpperCase() === "COMPLETED").length;
    const rejectedCount = bookings.filter((b) =>
      ["REJECTED", "CANCELLED"].includes(String(b.status || "").toUpperCase())
    ).length;
    contextService.setScreenData("droneBooking", {
      bookings,
      pendingCount,
      completedCount,
      rejectedCount,
      sprayType,
      crop,
      fieldArea,
      estimatedCost,
      selectedProviderName: selectedProvider?.provider_name || null,
    });
  }, [bookings, sprayType, crop, fieldArea, estimatedCost, selectedProvider]);

  const handleSubmitBooking = async () => {
    if (!fieldArea || parseFloat(fieldArea) <= 0) {
      toast.error("Enter a valid field area greater than 0");
      return;
    }
    if (!selectedProviderId) {
      toast.error("Select a spray service provider");
      return;
    }
    if (!contactNumber || contactNumber.length < 10) {
      toast.error("Provide a valid contact number");
      return;
    }
    if (!bookingDate || bookingDate < todayDateStr) {
      toast.error(`Select today (${todayDateStr}) or a future date`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/drone-bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spray_type: sprayType,
          crop,
          field_area: parseFloat(fieldArea),
          area_unit: "Acres",
          booking_date: bookingDate,
          preferred_time: preferredTime,
          farmer_contact: contactNumber,
          field_location: fieldLocation,
          additional_notes: additionalNotes,
          provider_id: selectedProviderId,
          farmer_id: user?.id || "farmer-demo-1",
          farmer_name: user?.full_name || user?.user_metadata?.full_name || user?.name || "Farmer",
          farmer_email: user?.email || "",
        }),
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.detail || "Failed to create booking");
      }

      toast.success("Spray service request submitted");
      setAdditionalNotes("");
      fetchData();
    } catch (err: any) {
      toast.error(err.message || "Failed to submit booking");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <AgriLoader variant="plant" size="lg" layout="stack" label="Preparing your dashboard..." />
      </div>
    );
  }

  const latestBooking = bookings[0] || null;

  return (
    <div className="w-full space-y-6 animate-fade-in min-w-0">
      {/* Header with prominent Booking History button */}
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Drone and Pump Spray Booking
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Schedule aerial drones or motorized pump sprayers with server-side cost calculation and live status tracking.
          </p>
        </div>

        <Button asChild variant="outline" size="sm" className="self-start sm:self-auto shrink-0 gap-2">
          <Link to="/farmer/spray-booking/history">
            <History className="w-4 h-4" strokeWidth={1.5} />
            <span>Booking history</span>
            <Badge variant="secondary" className="tabular-nums px-1.5 py-0 text-xs">
              {bookings.length}
            </Badge>
          </Link>
        </Button>
      </div>

      {/* Full-width balanced booking form — zero lopsided whitespace */}
      <Card className="w-full">
        <CardHeader className="border-b border-border pb-5">
          <CardTitle>New spraying request</CardTitle>
          <CardDescription>Specify field area, date window, and preferred operator</CardDescription>
        </CardHeader>
        <CardContent className="pt-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="spray_type">Service type</Label>
              <Select value={sprayType} onValueChange={(val) => { setSprayType(val); setSelectedProviderId(""); }}>
                <SelectTrigger id="spray_type" className="h-10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Drone Spray">Drone aerial spray</SelectItem>
                  <SelectItem value="Pump Spray">Motorized heavy pump spray</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="crop">Crop</Label>
              <Select value={crop} onValueChange={setCrop}>
                <SelectTrigger id="crop" className="h-10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Organic Sona Masoori Rice">Organic Sona Masoori Rice</SelectItem>
                  <SelectItem value="Raw Cotton Bales">Raw Cotton Bales</SelectItem>
                  <SelectItem value="Sharbati Wheat">Sharbati Wheat</SelectItem>
                  <SelectItem value="Hybrid Maize">Hybrid Maize</SelectItem>
                  <SelectItem value="Red Chili">Red Chili</SelectItem>
                  <SelectItem value="Sugarcane">Sugarcane</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="field_area">Field area (acres)</Label>
              <Input
                id="field_area"
                type="number"
                step="0.5"
                min="0.5"
                value={fieldArea}
                onChange={(e) => setFieldArea(e.target.value)}
                className="h-10 tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="booking_date">Preferred date</Label>
              <Input
                id="booking_date"
                type="date"
                min={todayDateStr}
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                className="h-10"
              />
              <p className="text-[11px] text-muted-foreground meta-mono">From {todayDateStr} onwards</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="preferred_time">Time slot</Label>
              <Select value={preferredTime} onValueChange={setPreferredTime}>
                <SelectTrigger id="preferred_time" className="h-10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Morning (07:00 AM - 10:00 AM)">Morning (07:00 – 10:00)</SelectItem>
                  <SelectItem value="Mid-day (10:00 AM - 01:00 PM)">Mid-day (10:00 – 13:00)</SelectItem>
                  <SelectItem value="Evening (03:00 PM - 06:00 PM)">Evening (15:00 – 18:00)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contact">Phone number</Label>
              <Input
                id="contact"
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
                placeholder="+91 9876543210"
                className="h-10"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="location">Field location</Label>
              <Input
                id="location"
                value={fieldLocation}
                onChange={(e) => setFieldLocation(e.target.value)}
                placeholder="Kurnool Sector 4, Andhra Pradesh"
                className="h-10"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes (optional)</Label>
              <Textarea
                id="notes"
                rows={2}
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="Specify low-altitude coverage or disease focus"
              />
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <Label>Service provider</Label>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {providers.map((p) => {
                const selected = selectedProviderId === p.id;
                return (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => setSelectedProviderId(p.id)}
                    className={`w-full text-left p-3.5 rounded-lg border transition-colors duration-150 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      selected
                        ? "border-primary bg-accent/50"
                        : "border-border bg-background hover:bg-muted/60"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-sm text-foreground truncate">{p.provider_name}</p>
                      <p className="text-xs text-muted-foreground inline-flex items-center gap-1.5 mt-0.5">
                        <span>{p.service_type}</span>
                        <span>·</span>
                        <Star className="w-3 h-3 text-agri-amber" strokeWidth={1.5} />
                        <span className="tabular-nums">{p.rating}</span>
                      </p>
                    </div>
                    <div className="sm:text-right shrink-0">
                      <p className="font-medium text-sm tabular-nums text-foreground">₹{p.rate_per_acre}/acre</p>
                      <p className="text-[11px] text-primary">Verified operator</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-border flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {selectedProvider ? (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                <span className="text-muted-foreground">
                  Area: <strong className="font-medium tabular-nums text-foreground">{fieldArea} acres</strong>
                </span>
                <span className="text-muted-foreground">
                  Rate: <strong className="font-medium tabular-nums text-foreground">₹{selectedProvider.rate_per_acre}/acre</strong>
                </span>
                <span className="text-muted-foreground">
                  Estimated total:{" "}
                  <strong className="text-xl font-medium tabular-nums text-primary ml-1">
                    ₹{estimatedCost.toLocaleString("en-IN")}
                  </strong>
                </span>
              </div>
            ) : (
              <div className="text-xs text-muted-foreground">Select a service provider to preview estimated total.</div>
            )}

            <Button onClick={handleSubmitBooking} disabled={submitting} className="w-full lg:w-auto lg:min-w-[240px] h-11">
              {submitting ? <AgriLoaderIcon variant="delivery" size="xs" /> : null}
              {submitting ? "Processing your order..." : "Submit booking request"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Compact single-row latest booking preview linking directly to full-width history page */}
      {latestBooking && (
        <Card className="w-full bg-card border-border">
          <CardContent className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 min-w-0">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Latest booking</p>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <span className="font-medium text-sm text-foreground">{latestBooking.crop}</span>
                  <span className="meta-mono text-[11px] text-muted-foreground">{latestBooking.booking_id}</span>
                  {getStatusBadge(latestBooking.status)}
                </div>
              </div>
              <span className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                {latestBooking.provider_name}
              </span>
              <span className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                {latestBooking.field_location}
              </span>
              <span className="text-xs font-medium tabular-nums text-foreground">
                {latestBooking.field_area} ac · ₹{Number(latestBooking.estimated_cost || 0).toLocaleString("en-IN")}
              </span>
            </div>

            <Button asChild variant="outline" size="sm" className="self-start lg:self-auto shrink-0 gap-1.5">
              <Link to="/farmer/spray-booking/history">
                View all bookings ({bookings.length})
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default DroneBooking;
