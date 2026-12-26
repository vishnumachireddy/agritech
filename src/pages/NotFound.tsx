import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/BrandMark";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background px-4 text-center">
      <BrandMark size="sm" className="mb-8" />
      <p className="meta-mono text-xs text-muted-foreground mb-2">Error 404</p>
      <h1 className="text-3xl font-medium tracking-[-0.02em] text-foreground">Page not found</h1>
      <p className="mt-2 text-sm text-muted-foreground max-w-sm">
        No page exists at <span className="meta-mono text-foreground">{location.pathname}</span>.
      </p>
      <Button asChild className="mt-6">
        <Link to="/">Return to home</Link>
      </Button>
    </div>
  );
};

export default NotFound;
