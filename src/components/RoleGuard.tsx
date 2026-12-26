import { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { AgriLoader } from "@/components/ui/agri-loader";

interface RoleGuardProps {
  children: ReactNode;
  allowedRole?: "farmer" | "consumer";
}

const RoleGuard = ({ children, allowedRole }: RoleGuardProps) => {
  const { user, role, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <AgriLoader variant="sprout" size="lg" layout="stack" label="Verifying your session..." />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth/login" replace />;
  }

  // Only redirect if a specific role was required and doesn't match
  if (allowedRole && role && role !== allowedRole) {
    return <Navigate to={`/${role}/dashboard`} replace />;
  }

  return <>{children}</>;
};

export default RoleGuard;
