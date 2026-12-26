import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { AgriLoaderIcon } from "@/components/ui/agri-loader";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { BrandMark } from "@/components/BrandMark";
import { ArrowLeft, Eye, EyeOff, Sprout, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { API_BASE } from "@/config";

const Login = () => {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Invalid credentials");
      }

      login(data.user, data.token);
      toast.success(`Signed in as ${data.user.full_name || "user"}`);

      if (data.user?.role === "consumer") {
        navigate("/consumer/dashboard");
      } else {
        navigate("/farmer/dashboard");
      }
    } catch (err: any) {
      toast.error(err.message || "Sign in failed. Please check your credentials.");
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (demoEmail: string, demoPass: string, roleLabel: string) => {
    setEmail(demoEmail);
    setPassword(demoPass);
    toast.info(`Filled ${roleLabel} demo credentials. Select Sign in to continue.`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="h-16 px-4 sm:px-6 flex items-center justify-between max-w-[1280px] w-full mx-auto">
        <Link to="/" className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
          <BrandMark size="sm" />
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors duration-150"
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
          Back to home
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8 pb-24">
        <Card className="w-full max-w-md border-border">
          <CardHeader className="space-y-1.5 px-6 pt-6 pb-4">
            <CardTitle className="text-2xl font-medium tracking-[-0.02em] text-foreground">
              Sign in to AgroSmart AI
            </CardTitle>
            <CardDescription className="text-sm">
              Enter your email and password. Your farmer or buyer workspace opens automatically.
            </CardDescription>
          </CardHeader>

          <CardContent className="px-6 pb-6">
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-sm font-medium">
                  Email address
                </Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  required
                  className="h-10 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password" className="text-sm font-medium">
                  Password
                </Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    required
                    className="h-10 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-0 top-0 h-10 w-10 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors duration-150"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                    ) : (
                      <Eye className="w-4 h-4" strokeWidth={1.5} />
                    )}
                  </button>
                </div>
              </div>

              <Button type="submit" className="w-full h-11 text-sm font-medium mt-2" disabled={loading}>
                {loading ? (
                  <>
                    <AgriLoaderIcon variant="sprout" size="xs" />
                    Signing in...
                  </>
                ) : (
                  "Sign in"
                )}
              </Button>
            </form>

            <div className="mt-6 pt-5 border-t border-border space-y-3">
              <div>
                <p className="text-xs font-medium text-foreground">Demo accounts</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Select a role to fill the form above, then sign in.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => fillDemo("farmer@agri.com", "farmer123", "Farmer")}
                  className="flex flex-col items-start gap-1 rounded-lg border border-border bg-background hover:bg-muted px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <Sprout className="w-3.5 h-3.5 text-primary" strokeWidth={1.5} />
                    Farmer demo
                  </span>
                  <span className="meta-mono text-[11px] text-muted-foreground">farmer@agri.com</span>
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo("consumer@agri.com", "consumer123", "Consumer")}
                  className="flex flex-col items-start gap-1 rounded-lg border border-border bg-background hover:bg-muted px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <ShoppingCart className="w-3.5 h-3.5 text-muted-foreground" strokeWidth={1.5} />
                    Consumer demo
                  </span>
                  <span className="meta-mono text-[11px] text-muted-foreground">consumer@agri.com</span>
                </button>
              </div>
            </div>

            <p className="text-center text-sm text-muted-foreground mt-6">
              New to AgroSmart AI?{" "}
              <Link to="/auth/register" className="text-primary font-medium hover:underline">
                Create account
              </Link>
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  );
};

export default Login;
