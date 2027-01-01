import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from "react";
import { API_BASE } from "@/config";

export type AppRole = "farmer" | "consumer" | "admin";

interface AuthContextType {
  user: Record<string, any> | null;
  role: AppRole | null;
  token: string | null;
  loading: boolean;
  login: (userData: Record<string, any>, userToken: string) => void;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  role: null,
  token: null,
  loading: false,
  login: () => {},
  signOut: async () => {},
  refreshProfile: async () => {},
});

export const useAuth = () => useContext(AuthContext);

function isJwtExpired(token: string): boolean {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return true;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (typeof payload.exp !== "number") return false;
    return Date.now() >= payload.exp * 1000;
  } catch {
    return false;
  }
}

function clearAuthStorage() {
  localStorage.removeItem("agri_token");
  localStorage.removeItem("agri_user");
  localStorage.removeItem("access_token");
  localStorage.removeItem("user");
}

function writeAuthStorage(userData: Record<string, any>, userToken?: string) {
  if (userToken) {
    localStorage.setItem("agri_token", userToken);
    localStorage.setItem("access_token", userToken);
  }
  const serialized = JSON.stringify(userData);
  localStorage.setItem("agri_user", serialized);
  localStorage.setItem("user", serialized);
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const getInitialState = () => {
    if (typeof window === "undefined") {
      return { user: null, role: null, token: null };
    }
    const savedToken =
      localStorage.getItem("agri_token") || localStorage.getItem("access_token");
    const savedUserStr =
      localStorage.getItem("agri_user") || localStorage.getItem("user");

    if (savedToken && isJwtExpired(savedToken)) {
      clearAuthStorage();
      return { user: null, role: null, token: null };
    }

    if (savedToken && savedUserStr) {
      try {
        const parsed = JSON.parse(savedUserStr);
        const rawRole = parsed?.role;
        const resolvedRole: AppRole | null =
          rawRole === "admin" || rawRole === "consumer" || rawRole === "farmer" ? rawRole : null;
        return {
          user: parsed,
          role: resolvedRole,
          token: savedToken,
        };
      } catch {
        clearAuthStorage();
      }
    }
    return { user: null, role: null, token: null };
  };

  const initial = getInitialState();
  const [user, setUser] = useState<Record<string, any> | null>(initial.user);
  const [role, setRole] = useState<AppRole | null>(initial.role);
  const [token, setToken] = useState<string | null>(initial.token);
  const [loading, setLoading] = useState<boolean>(false);

  const clearSession = useCallback(() => {
    clearAuthStorage();
    setUser(null);
    setRole(null);
    setToken(null);
    setLoading(false);
    window.dispatchEvent(new Event("agri_auth_changed"));
  }, []);

  const fetchCurrentProfile = useCallback(async (storedToken: string) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    try {
      const res = await fetch(`${API_BASE}/auth/me`, {
        headers: {
          Authorization: `Bearer ${storedToken}`,
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const profile = await res.json();
        const rawRole = profile?.role;
        const resolvedRole: AppRole | null =
          rawRole === "admin" || rawRole === "consumer" || rawRole === "farmer" ? rawRole : null;
        setUser(profile);
        setRole(resolvedRole);
        writeAuthStorage(profile);
      } else if (res.status === 401 || res.status === 403) {
        clearSession();
      }
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      const name = err instanceof Error ? err.name : "";
      if (name !== "AbortError" && import.meta.env.DEV) {
        console.warn("Background profile check:", name);
      }
    }
  }, [clearSession]);

  useEffect(() => {
    const savedToken =
      localStorage.getItem("agri_token") || localStorage.getItem("access_token");
    if (savedToken && !isJwtExpired(savedToken)) {
      void fetchCurrentProfile(savedToken);
    }
    const onSessionExpired = () => clearSession();
    window.addEventListener("agri_session_expired", onSessionExpired);
    return () => window.removeEventListener("agri_session_expired", onSessionExpired);
  }, [clearSession, fetchCurrentProfile]);

  const login = (userData: Record<string, any>, userToken: string) => {
    writeAuthStorage(userData, userToken);
    const rawRole = userData?.role;
    const resolvedRole: AppRole | null =
      rawRole === "admin" || rawRole === "consumer" || rawRole === "farmer" ? rawRole : null;
    setToken(userToken);
    setUser(userData);
    setRole(resolvedRole);
    setLoading(false);
    window.dispatchEvent(new Event("agri_auth_changed"));
  };

  const signOut = async () => {
    clearSession();
  };

  const refreshProfile = async () => {
    const savedToken =
      localStorage.getItem("agri_token") || localStorage.getItem("access_token");
    if (savedToken && !isJwtExpired(savedToken)) {
      await fetchCurrentProfile(savedToken);
    }
  };

  return (
    <AuthContext.Provider
      value={{ user, role, token, loading, login, signOut, refreshProfile }}
    >
      {children}
    </AuthContext.Provider>
  );
};
