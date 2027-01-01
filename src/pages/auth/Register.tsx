import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { AgriLoaderIcon } from "@/components/ui/agri-loader";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { X } from "lucide-react";
import { API_BASE } from "@/config";

const cropOptions = [
  "Rice", "Wheat", "Maize", "Sugarcane", "Cotton",
  "Soybean", "Groundnut", "Mustard", "Potato", "Tomato",
  "Onion", "Chilli", "Turmeric", "Banana", "Mango",
];

const MANUAL_OPTION = "__manual__";

const nativeSelectClass =
  "notranslate flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2";

const Register = () => {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [role, setRole] = useState<string>("farmer");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [region, setRegion] = useState("");
  const [showOtpDialog, setShowOtpDialog] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  // Farmer-specific fields (supporting manual entry for any custom crop)
  const [primaryCrop, setPrimaryCrop] = useState("");
  const [primaryCropCustom, setPrimaryCropCustom] = useState("");
  const [secondaryCrop, setSecondaryCrop] = useState("");
  const [secondaryCropCustom, setSecondaryCropCustom] = useState("");
  const [landArea, setLandArea] = useState("");
  const [totalYield, setTotalYield] = useState("");
  const [monthlyProduction, setMonthlyProduction] = useState("");
  const [expectedPrice, setExpectedPrice] = useState("");
  const [waterAvailability, setWaterAvailability] = useState("Medium");
  const [farmingType, setFarmingType] = useState("Mixed");
  const [harvestCycle, setHarvestCycle] = useState("Seasonal");

  // Location state
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [locationStatus, setLocationStatus] = useState<string>("");

  const resolvedPrimaryCrop =
    primaryCrop === MANUAL_OPTION ? primaryCropCustom.trim() : primaryCrop.trim();
  const resolvedSecondaryCrop =
    secondaryCrop === MANUAL_OPTION
      ? secondaryCropCustom.trim()
      : secondaryCrop === "none"
      ? ""
      : secondaryCrop.trim();

  // Auto-detect location on mount for farmers
  useEffect(() => {
    if (role === "farmer" && navigator.geolocation) {
      setLocationStatus("Detecting location...");
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLatitude(pos.coords.latitude);
          setLongitude(pos.coords.longitude);
          setLocationStatus(`Location detected (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`);
        },
        () => {
          setLocationStatus("Location access denied — region will be saved manually.");
          setLatitude(null);
          setLongitude(null);
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    }
  }, [role]);

  const handleInitiateRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !email.includes("@")) {
      toast.error("Please enter a valid email address");
      return;
    }
    if (password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    if (!phone.trim() || !region.trim()) {
      toast.error("Phone and Region are required");
      return;
    }
    if (
      role === "farmer" &&
      (!resolvedPrimaryCrop || !landArea || !totalYield || !monthlyProduction || !expectedPrice)
    ) {
      toast.error("Please fill all farming details (including crop name)");
      return;
    }

    setSendingOtp(true);
    try {
      const res = await fetch(`${API_BASE}/auth/send-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), purpose: "registration" })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to dispatch verification code");
      }

      setShowOtpDialog(true);
      toast.success(`Verification code dispatched to ${email}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to dispatch OTP. Please check your email connection.");
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyAndCompleteRegister = async () => {
    if (!otpCode || otpCode.trim().length !== 6) {
      toast.error("Please enter the 6-digit verification code");
      return;
    }

    setVerifyingOtp(true);
    try {
      const payload: Record<string, any> = {
        email: email.trim().toLowerCase(),
        password,
        full_name: fullName,
        role,
        phone,
        region,
        otp: otpCode.trim()
      };

      if (role === "farmer") {
        payload.primary_crop = resolvedPrimaryCrop;
        payload.secondary_crop = resolvedSecondaryCrop;
        payload.land_area = parseFloat(landArea) || 0;
        payload.total_yield = parseFloat(totalYield) || 0;
        payload.monthly_production = parseFloat(monthlyProduction) || 0;
        payload.expected_price = parseFloat(expectedPrice) || 0;
        payload.water_availability = waterAvailability;
        payload.farming_type = farmingType;
        payload.harvest_cycle = harvestCycle;
        if (latitude !== null && longitude !== null) {
          payload.latitude = latitude;
          payload.longitude = longitude;
        }
      }

      const res = await fetch(`${API_BASE}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Registration failed");
      }

      login(data.user, data.token);
      toast.success("Account created and verified successfully!");
      setShowOtpDialog(false);
      if (role === "consumer") {
        navigate("/consumer/dashboard");
      } else {
        navigate("/farmer/dashboard");
      }
    } catch (err: any) {
      toast.error(err.message || "Verification failed. Please check your OTP code.");
    } finally {
      setVerifyingOtp(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-3 py-6 sm:px-4 sm:py-8">
      <Card className="w-full max-w-lg shadow-md border-border">
        <CardHeader className="text-center px-4 sm:px-6 pb-4">
          <div className="mx-auto w-10 h-10 rounded-lg bg-primary flex items-center justify-center mb-3">
            <span className="text-base font-semibold text-primary-foreground">A</span>
          </div>
          <CardTitle className="font-display text-xl font-semibold">Create account</CardTitle>
          <CardDescription className="text-xs sm:text-sm">Register with AgroSmart AI as a farmer or consumer</CardDescription>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
          <form onSubmit={handleInitiateRegister} className="space-y-4">
            {/* Role Selection — native translate="no" select prevents Google Translate text concatenation */}
            <div className="space-y-2">
              <Label htmlFor="role">Role</Label>
              <select
                id="role"
                translate="no"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className={nativeSelectClass}
              >
                <option value="farmer">Farmer</option>
                <option value="consumer">Consumer</option>
              </select>
            </div>

            {/* Common Fields */}
            <div className="space-y-2">
              <Label htmlFor="fullName">Full Name</Label>
              <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your full name" required className="h-10 text-sm" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required className="h-10 text-sm" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimum 6 characters" required className="h-10 text-sm" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">Phone Number</Label>
              <Input id="phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 9876543210" required className="h-10 text-sm" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="region">Region / District</Label>
              <Input id="region" value={region} onChange={(e) => setRegion(e.target.value)} placeholder="e.g. Nashik, Maharashtra" required className="h-10 text-sm" />
            </div>

            {/* Farmer-specific Fields */}
            {role === "farmer" && (
              <div className="space-y-4 border-t border-border pt-4">
                <h3 className="text-sm font-semibold text-foreground">Farming Details</h3>

                {locationStatus && (
                  <p className="text-xs text-muted-foreground">{locationStatus}</p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="primaryCrop">Primary Crop</Label>
                    {primaryCrop === MANUAL_OPTION ? (
                      <div className="relative">
                        <Input
                          id="primaryCrop"
                          autoFocus
                          value={primaryCropCustom}
                          onChange={(e) => setPrimaryCropCustom(e.target.value)}
                          placeholder="Enter crop name (e.g. Black Gram)"
                          required
                          className="h-10 text-sm pr-9"
                        />
                        <button
                          type="button"
                          onClick={() => { setPrimaryCrop(""); setPrimaryCropCustom(""); }}
                          title="Back to crop list"
                          aria-label="Back to crop list"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <select
                        id="primaryCrop"
                        translate="no"
                        value={primaryCrop}
                        onChange={(e) => setPrimaryCrop(e.target.value)}
                        required
                        className={nativeSelectClass}
                      >
                        <option value="">Select crop...</option>
                        {cropOptions.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                        <option value={MANUAL_OPTION}>Other (Enter manually)</option>
                      </select>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="secondaryCrop">Secondary Crop (optional)</Label>
                    {secondaryCrop === MANUAL_OPTION ? (
                      <div className="relative">
                        <Input
                          id="secondaryCrop"
                          autoFocus
                          value={secondaryCropCustom}
                          onChange={(e) => setSecondaryCropCustom(e.target.value)}
                          placeholder="Enter secondary crop name"
                          className="h-10 text-sm pr-9"
                        />
                        <button
                          type="button"
                          onClick={() => { setSecondaryCrop(""); setSecondaryCropCustom(""); }}
                          title="Back to crop list"
                          aria-label="Back to crop list"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <select
                        id="secondaryCrop"
                        translate="no"
                        value={secondaryCrop}
                        onChange={(e) => setSecondaryCrop(e.target.value)}
                        className={nativeSelectClass}
                      >
                        <option value="">Select crop...</option>
                        <option value="none">None</option>
                        {cropOptions.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                        <option value={MANUAL_OPTION}>Other (Enter manually)</option>
                      </select>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="landArea">Total Land Area (acres)</Label>
                    <Input id="landArea" type="number" step="0.1" value={landArea} onChange={(e) => setLandArea(e.target.value)} placeholder="e.g. 5" required className="h-10 text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="totalYield">Total Yield (kg)</Label>
                    <Input id="totalYield" type="number" step="1" value={totalYield} onChange={(e) => setTotalYield(e.target.value)} placeholder="e.g. 2000" required className="h-10 text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="monthlyProduction">Monthly Production (kg)</Label>
                    <Input id="monthlyProduction" type="number" step="1" value={monthlyProduction} onChange={(e) => setMonthlyProduction(e.target.value)} placeholder="e.g. 500" required className="h-10 text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="expectedPrice">Expected Price (₹/kg)</Label>
                    <Input id="expectedPrice" type="number" step="0.5" value={expectedPrice} onChange={(e) => setExpectedPrice(e.target.value)} placeholder="e.g. 25" required className="h-10 text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="waterAvailability">Water Availability</Label>
                    <select
                      id="waterAvailability"
                      translate="no"
                      value={waterAvailability}
                      onChange={(e) => setWaterAvailability(e.target.value)}
                      className={nativeSelectClass}
                    >
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="farmingType">Farming Type</Label>
                    <select
                      id="farmingType"
                      translate="no"
                      value={farmingType}
                      onChange={(e) => setFarmingType(e.target.value)}
                      className={nativeSelectClass}
                    >
                      <option value="Organic">Organic</option>
                      <option value="Mixed">Mixed</option>
                      <option value="Chemical">Chemical</option>
                    </select>
                  </div>
                  <div className="space-y-2 col-span-1 sm:col-span-2">
                    <Label htmlFor="harvestCycle">Harvest Cycle</Label>
                    <select
                      id="harvestCycle"
                      translate="no"
                      value={harvestCycle}
                      onChange={(e) => setHarvestCycle(e.target.value)}
                      className={nativeSelectClass}
                    >
                      <option value="Monthly">Monthly</option>
                      <option value="Seasonal">Seasonal</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            <Button type="submit" className="w-full h-10 text-sm font-semibold" disabled={sendingOtp}>
              {sendingOtp ? (
                <>
                  <AgriLoaderIcon variant="sprout" size="xs" className="mr-1.5" />
                  Sending Verification Code...
                </>
              ) : (
                "Verify Email & Register"
              )}
            </Button>
          </form>
          <p className="text-center text-sm text-muted-foreground mt-4">
            Already have an account?{" "}
            <Link to="/auth/login" className="text-primary underline">Sign In</Link>
          </p>
        </CardContent>
      </Card>

      {/* 6-Digit Email OTP Verification Dialog */}
      <Dialog open={showOtpDialog} onOpenChange={setShowOtpDialog}>
        <DialogContent className="w-[95vw] sm:max-w-md max-h-[90vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2 text-foreground">
              Verify Email Address
            </DialogTitle>
            <DialogDescription>
              We've dispatched a 6-digit verification code to <strong className="text-primary">{email}</strong>. Please check your inbox or spam folder.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="otp">Enter 6-Digit OTP</Label>
              <Input
                id="otp"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                placeholder="123456"
                className="text-center text-2xl tracking-widest font-mono font-bold"
                autoFocus
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Verification codes expire in 10 minutes. Please enter the code to activate your account.
            </p>
          </div>

          <DialogFooter className="flex flex-col sm:flex-row gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleInitiateRegister({ preventDefault: () => {} } as any)}
              disabled={sendingOtp || verifyingOtp}
              className="w-full sm:w-auto"
            >
              {sendingOtp ? (
                <>
                  <AgriLoaderIcon variant="sprout" size="xs" className="mr-1.5" />
                  Resending...
                </>
              ) : (
                "Resend OTP"
              )}
            </Button>
            <Button
              type="button"
              className="agri-gradient w-full sm:w-auto"
              onClick={handleVerifyAndCompleteRegister}
              disabled={verifyingOtp || otpCode.length !== 6}
            >
              {verifyingOtp ? (
                <>
                  <AgriLoaderIcon variant="sprout" size="xs" className="mr-1.5" />
                  Verifying...
                </>
              ) : (
                "Verify & Complete"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Register;
