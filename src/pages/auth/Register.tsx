import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { AgriLoaderIcon } from "@/components/ui/agri-loader";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { API_BASE } from "@/config";

const cropOptions = [
  "Rice", "Wheat", "Maize", "Sugarcane", "Cotton",
  "Soybean", "Groundnut", "Mustard", "Potato", "Tomato",
  "Onion", "Chilli", "Turmeric", "Banana", "Mango",
];

const Register = () => {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [role, setRole] = useState<string>("farmer");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [region, setRegion] = useState("");
  const [loading, setLoading] = useState(false);
  const [showOtpDialog, setShowOtpDialog] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  // Farmer-specific fields
  const [primaryCrop, setPrimaryCrop] = useState("");
  const [secondaryCrop, setSecondaryCrop] = useState("");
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

  // Auto-detect location on mount for farmers
  useEffect(() => {
    if (role === "farmer" && navigator.geolocation) {
      setLocationStatus("Detecting location...");
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLatitude(pos.coords.latitude);
          setLongitude(pos.coords.longitude);
          setLocationStatus(`📍 Location detected (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`);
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
    if (role === "farmer" && (!primaryCrop || !landArea || !totalYield || !monthlyProduction || !expectedPrice)) {
      toast.error("Please fill all farming details");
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
        payload.primary_crop = primaryCrop;
        payload.secondary_crop = secondaryCrop === "none" ? "" : secondaryCrop;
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
    <div className="min-h-screen flex items-center justify-center bg-background p-3 sm:p-4 my-2 sm:my-6">
      <Card className="w-full max-w-lg shadow-md border-border">
        <CardHeader className="text-center px-4 sm:px-6">
          <div className="mx-auto w-12 h-12 rounded-full agri-gradient flex items-center justify-center mb-2">
            <span className="text-lg font-bold text-primary-foreground">A</span>
          </div>
          <CardTitle className="font-display text-xl sm:text-2xl">Create Account</CardTitle>
          <CardDescription className="text-xs sm:text-sm">Join AgriAssist as a farmer or consumer</CardDescription>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
          <form onSubmit={handleInitiateRegister} className="space-y-4">
            {/* Role Selection */}
            <div className="space-y-2">
              <Label>Role</Label>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger className="h-10 text-sm">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="farmer">🌾 Farmer</SelectItem>
                  <SelectItem value="consumer">🛒 Consumer</SelectItem>
                </SelectContent>
              </Select>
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
              <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required className="h-10 text-sm" />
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

                {/* Location status */}
                {locationStatus && (
                  <p className="text-xs text-muted-foreground">{locationStatus}</p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>Primary Crop</Label>
                    <Select value={primaryCrop} onValueChange={setPrimaryCrop}>
                      <SelectTrigger className="h-10 text-sm">
                        <SelectValue placeholder="Select crop" />
                      </SelectTrigger>
                      <SelectContent>
                        {cropOptions.map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Secondary Crop (optional)</Label>
                    <Select value={secondaryCrop} onValueChange={setSecondaryCrop}>
                      <SelectTrigger className="h-10 text-sm">
                        <SelectValue placeholder="Select crop" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        {cropOptions.map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Total Land Area (acres)</Label>
                    <Input type="number" step="0.1" value={landArea} onChange={(e) => setLandArea(e.target.value)} placeholder="e.g. 5" required className="h-10 text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label>Total Yield (kg)</Label>
                    <Input type="number" step="1" value={totalYield} onChange={(e) => setTotalYield(e.target.value)} placeholder="e.g. 2000" required className="h-10 text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label>Monthly Production (kg)</Label>
                    <Input type="number" step="1" value={monthlyProduction} onChange={(e) => setMonthlyProduction(e.target.value)} placeholder="e.g. 500" required className="h-10 text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label>Expected Price (₹/kg)</Label>
                    <Input type="number" step="0.5" value={expectedPrice} onChange={(e) => setExpectedPrice(e.target.value)} placeholder="e.g. 25" required className="h-10 text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label>Water Availability</Label>
                    <Select value={waterAvailability} onValueChange={setWaterAvailability}>
                      <SelectTrigger className="h-10 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Low">Low</SelectItem>
                        <SelectItem value="Medium">Medium</SelectItem>
                        <SelectItem value="High">High</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Farming Type</Label>
                    <Select value={farmingType} onValueChange={setFarmingType}>
                      <SelectTrigger className="h-10 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Organic">Organic</SelectItem>
                        <SelectItem value="Mixed">Mixed</SelectItem>
                        <SelectItem value="Chemical">Chemical</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2 col-span-1 sm:col-span-2">
                    <Label>Harvest Cycle</Label>
                    <Select value={harvestCycle} onValueChange={setHarvestCycle}>
                      <SelectTrigger className="h-10 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Monthly">Monthly</SelectItem>
                        <SelectItem value="Seasonal">Seasonal</SelectItem>
                      </SelectContent>
                    </Select>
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
              <span>🌾</span> Verify Email Address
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
