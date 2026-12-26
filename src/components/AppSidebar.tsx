import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  ScanLine,
  Landmark,
  Cloud,
  BarChart3,
  MapPin,
  Droplets,
  MessageSquare,
  BookOpen,
  ShoppingCart,
  LogOut,
  Clock,
  Plane,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useLanguage } from "@/hooks/useLanguage";

const navSections = [
  {
    label: "Field operations",
    items: [
      { to: "/farmer/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/farmer/weather", label: "Weather", icon: Cloud },
      { to: "/farmer/crop-scanner", label: "Crop Scanner", icon: ScanLine },
      { to: "/farmer/irrigation", label: "Irrigation", icon: Droplets },
      { to: "/farmer/spray-booking", label: "Drone & Spray", icon: Plane },
      { to: "/agri-chrono", label: "AgriChrono", icon: Clock },
    ],
  },
  {
    label: "Planning & insights",
    items: [
      { to: "/farmer/crop-guidance", label: "Crop Guidance", icon: BookOpen },
      { to: "/farmer/fertilizer", label: "AI Chatbot", icon: MessageSquare },
      { to: "/farmer/demand-supply", label: "Demand & Supply", icon: BarChart3 },
      { to: "/farmer/regional-insights", label: "Regional Insights", icon: MapPin },
      { to: "/farmer/govt-schemes", label: "Govt Schemes", icon: Landmark },
    ],
  },
  {
    label: "Commerce",
    items: [
      { to: "/farmer/orders", label: "Orders", icon: ShoppingCart },
    ],
  },
];

interface AppSidebarProps {
  isMobile?: boolean;
  onClose?: () => void;
}

const AppSidebar = ({ isMobile = false, onClose }: AppSidebarProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const { t } = useLanguage();

  const handleLogout = async () => {
    onClose?.();
    await signOut();
    navigate("/auth/login");
  };

  const handleLinkClick = () => {
    if (isMobile && onClose) onClose();
  };

  const content = (
    <>
      <nav aria-label="Farmer navigation" className="flex-1 overflow-y-auto pr-1">
        {navSections.map((section, idx) => (
          <div key={section.label} className={idx === 0 ? "" : "mt-6"}>
            <p className="px-3 mb-2 text-xs font-normal text-muted-foreground">
              {t(section.label)}
            </p>
            <div className="space-y-1">
              {section.items.map((item) => {
                const isActive = location.pathname === item.to;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={handleLinkClick}
                    className={`group flex items-center gap-2.5 px-3 rounded-lg text-[14px] transition-colors duration-150 ${
                      isMobile ? "h-11" : "h-9"
                    } ${
                      isActive
                        ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium border border-border shadow-[0_1px_2px_rgba(0,0,0,0.03)] dark:shadow-none"
                        : "text-sidebar-foreground font-normal border border-transparent hover:bg-background/70 hover:text-foreground"
                    }`}
                  >
                    <item.icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
                      }`}
                      strokeWidth={1.5}
                    />
                    <span className="truncate">{t(item.label)}</span>
                    {isActive && (
                      <span className="ml-auto w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="pt-3 mt-4 border-t border-sidebar-border">
        <button
          type="button"
          onClick={handleLogout}
          className={`flex items-center gap-2.5 w-full px-3 rounded-lg text-[14px] text-muted-foreground hover:text-destructive hover:bg-destructive/5 transition-colors duration-150 ${
            isMobile ? "h-11" : "h-9"
          }`}
        >
          <LogOut className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          <span>{t("Logout")}</span>
        </button>
      </div>
    </>
  );

  if (isMobile) {
    return <div className="flex flex-col h-full">{content}</div>;
  }

  return (
    <aside className="hidden lg:flex w-60 min-h-[calc(100vh-3.5rem)] sticky top-14 self-start max-h-[calc(100vh-3.5rem)] bg-sidebar border-r border-sidebar-border flex-col p-4 shrink-0">
      {content}
    </aside>
  );
};

export default AppSidebar;
