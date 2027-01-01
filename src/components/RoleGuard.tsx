import { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { AgriLoader } from "@/components/ui/agri-loader";

export type AppRole = "farmer" | "consumer" | "admin";

interface RoleGuardProps {
  children: ReactNode;
  allowedRole?: AppRole | AppRole[];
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

  if (allowedRole) {
    const allowedList = Array.isArray(allowedRole) ? allowedRole : [allowedRole];
    if (!role || !allowedList.includes(role)) {
      const home = role === "admin" ? "/admin/monitoring" : role === "consumer" ? "/consumer/dashboard" : role === "farmer" ? "/farmer/dashboard" : "/auth/login";
      return <Navigate to={home} replace />;
    }
  }

  return <>{children}</>;
};

export default RoleGuard;
