import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { AgriLoaderIcon } from "@/components/ui/agri-loader";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Leaf } from "lucide-react";
import { toast } from "sonner";
import { API_BASE } from "@/config";

const Login = () => {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [slowNotice, setSlowNotice] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setSlowNotice(false);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);
    const slowTimer = setTimeout(() => setSlowNotice(true), 4000);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
        signal: controller.signal,
      });

      if (res.status === 429) {
        throw new Error("The server is temporarily rate-limiting requests (HTTP 429). Please wait 1 minute and try again.");
      }

      const contentType = res.headers.get("content-type") || "";
      const data = contentType.includes("application/json") ? await res.json() : {};
      if (!res.ok) {
        throw new Error(data.detail || `Login failed (HTTP ${res.status})`);
      }

      login(data.user, data.token);
      toast.success(`Signed in as ${data.user.full_name || data.user.email}`);

      if (data.user?.role === "admin") {
        navigate("/admin/monitoring");
      } else if (data.user?.role === "consumer") {
        navigate("/consumer/dashboard");
      } else {
        navigate("/farmer/dashboard");
      }
    } catch (err: unknown) {
      const errObj = err instanceof Error ? err : new Error(String(err));
      const msg =
        errObj.name === "AbortError"
          ? "Login timed out while the server was waking up. Please try again in a few seconds."
          : errObj.message === "Failed to fetch"
          ? "Could not reach the backend server. Verify the API is running and retry."
          : errObj.message || "Login failed. Please check your credentials.";
      toast.error(msg);
    } finally {
      clearTimeout(timeoutId);
      clearTimeout(slowTimer);
      setSlowNotice(false);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md border-border shadow-sm">
        <CardHeader className="text-center px-6 pb-4">
          <Link to="/" className="mx-auto w-10 h-10 rounded-lg bg-primary text-primary-foreground flex items-center justify-center mb-3">
            <Leaf className="w-5 h-5" strokeWidth={1.75} />
          </Link>
          <CardTitle className="font-display text-xl font-semibold">Sign in to AgroSmart AI</CardTitle>
          <CardDescription className="text-xs sm:text-sm">Enter your email and password. Your account role loads automatically.</CardDescription>
        </CardHeader>
        <CardContent className="px-6">
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required className="h-10 text-sm" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" required className="h-10 text-sm" />
            </div>
            <Button type="submit" className="w-full h-10 text-sm font-medium" disabled={loading}>
              {loading ? (
                <>
                  <AgriLoaderIcon variant="sprout" size="xs" className="mr-1.5" />
                  {slowNotice ? "Connecting to server..." : "Signing in"}
                </>
              ) : (
                "Sign in"
              )}
            </Button>
          </form>

          <p className="text-center text-sm text-muted-foreground mt-4">
            New to AgroSmart AI?{" "}
            <Link to="/auth/register" className="text-primary underline underline-offset-4">Create account</Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
};

export default Login;
