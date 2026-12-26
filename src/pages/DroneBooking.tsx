import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Loader2, Plane, CheckCircle2, Clock, MapPin, Calendar, Phone, XCircle, Wrench, Star } from "lucide-react";
import { API_BASE } from "@/config";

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

  const handleCancelBooking = async (bookingId: string) => {
    try {
      const res = await fetch(`${API_BASE}/drone-bookings/${bookingId}/status`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "CANCELLED", notes: "Cancelled by farmer" }),
      });
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.detail || "Could not cancel booking");
      }
      toast.success("Booking cancelled");
      fetchData();
    } catch (err: any) {
      toast.error(err.message || "Cancellation failed");
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status?.toUpperCase()) {
      case "PENDING":
        return <Badge variant="outline" className="border-agri-amber/40 text-agri-amber bg-agri-amber/10 gap-1"><Clock className="w-3 h-3" strokeWidth={1.5} /> Requested</Badge>;
      case "ACCEPTED":
        return <Badge variant="outline" className="border-agri-blue/40 text-agri-blue bg-agri-blue/10 gap-1"><CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> Accepted</Badge>;
      case "SCHEDULED":
        return <Badge variant="secondary" className="gap-1"><Calendar className="w-3 h-3" strokeWidth={1.5} /> Scheduled</Badge>;
      case "IN_PROGRESS":
        return <Badge variant="outline" className="border-agri-orange/40 text-agri-orange bg-agri-orange/10 gap-1"><Plane className="w-3 h-3" strokeWidth={1.5} /> In progress</Badge>;
      case "COMPLETED":
        return <Badge variant="default" className="gap-1"><CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> Completed</Badge>;
      case "REJECTED":
        return <Badge variant="destructive" className="gap-1"><XCircle className="w-3 h-3" strokeWidth={1.5} /> Rejected</Badge>;
      case "CANCELLED":
        return <Badge variant="outline" className="gap-1"><XCircle className="w-3 h-3" strokeWidth={1.5} /> Cancelled</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-sm text-muted-foreground gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-primary" strokeWidth={1.5} />
        <span>Loading spray bookings...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in min-w-0">
      <div className="pb-5 border-b border-border">
        <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
          Drone and Pump Spray Booking
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Schedule aerial drones or motorized pump sprayers with server-side cost calculation and live status tracking.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Card className="lg:col-span-7">
          <CardHeader className="border-b border-border pb-5">
            <CardTitle>New spraying request</CardTitle>
            <CardDescription>Specify field area, date window, and preferred operator</CardDescription>
          </CardHeader>
          <CardContent className="pt-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

            <div className="space-y-2 pt-2">
              <Label>Service provider</Label>
              <div className="space-y-2">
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
                      <div>
                        <p className="font-medium text-sm text-foreground">{p.provider_name}</p>
                        <p className="text-xs text-muted-foreground inline-flex items-center gap-1.5 mt-0.5">
                          <span>{p.service_type}</span>
                          <span>·</span>
                          <Star className="w-3 h-3 text-agri-amber" strokeWidth={1.5} />
                          <span className="tabular-nums">{p.rating}</span>
                        </p>
                      </div>
                      <div className="sm:text-right">
                        <p className="font-medium text-sm tabular-nums text-foreground">₹{p.rate_per_acre}/acre</p>
                        <p className="text-[11px] text-primary">Verified operator</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedProvider && (
              <div className="bg-background p-4 rounded-lg border border-border space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Field area</span>
                  <span className="tabular-nums text-foreground">{fieldArea} acres</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Rate</span>
                  <span className="tabular-nums text-foreground">₹{selectedProvider.rate_per_acre}/acre</span>
                </div>
                <div className="border-t border-border pt-2 flex justify-between items-baseline">
                  <span className="font-medium text-foreground">Estimated total</span>
                  <span className="text-xl font-medium tabular-nums text-primary">₹{estimatedCost.toLocaleString("en-IN")}</span>
                </div>
              </div>
            )}

            <Button onClick={handleSubmitBooking} disabled={submitting} className="w-full h-11">
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} /> : null}
              {submitting ? "Submitting request..." : "Submit booking request"}
            </Button>
          </CardContent>
        </Card>

        {/* Booking tracker */}
        <Card className="lg:col-span-5">
          <CardHeader className="border-b border-border pb-4">
            <CardTitle>Booking status</CardTitle>
            <CardDescription>Live updates broadcast from spray operators</CardDescription>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            {bookings.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground text-sm">
                <Wrench className="w-7 h-7 mx-auto mb-2 opacity-30" strokeWidth={1.5} />
                <p>No active spray requests yet.</p>
              </div>
            ) : (
              bookings.map((b) => (
                <div key={b.id} className="p-4 rounded-lg border border-border bg-background space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">{b.spray_type}</p>
                      <h3 className="font-medium text-foreground text-sm truncate">{b.crop}</h3>
                    </div>
                    <span className="meta-mono text-[11px] text-muted-foreground shrink-0">{b.booking_id}</span>
                  </div>

                  <div>{getStatusBadge(b.status)}</div>

                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-border">
                    <div>
                      <p className="text-muted-foreground">Area / date</p>
                      <p className="text-foreground tabular-nums mt-0.5">{b.field_area} ac · {new Date(b.booking_date).toLocaleDateString("en-IN")}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-muted-foreground">Estimated cost</p>
                      <p className="font-medium text-foreground tabular-nums mt-0.5">₹{b.estimated_cost}</p>
                    </div>
                  </div>

                  <div className="text-xs space-y-1 text-muted-foreground">
                    <p className="flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                      <span className="truncate">{b.provider_name} · {b.provider_phone}</span>
                    </p>
                    <p className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                      <span className="truncate">{b.field_location}</span>
                    </p>
                  </div>

                  {b.status === "PENDING" && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleCancelBooking(b.id)}
                      className="w-full text-destructive hover:text-destructive"
                    >
                      Cancel request
                    </Button>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default DroneBooking;
