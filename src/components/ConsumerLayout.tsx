import { ReactNode, useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import ConsumerSidebar from "./ConsumerSidebar";
import BrandMark from "./BrandMark";
import { Globe, Moon, Sun, Menu } from "lucide-react";
import { useTheme } from "@/hooks/useTheme";
import { useLanguage } from "@/hooks/useLanguage";
import NotificationDropdown from "./NotificationDropdown";
import UserDropdown from "./UserDropdown";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

const ConsumerLayout = ({ children }: { children: ReactNode }) => {
  const { theme, toggleTheme } = useTheme();
  const { language, toggleLanguage } = useLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="h-14 bg-card border-b border-border flex items-center justify-between px-4 sm:px-6 shrink-0 z-20 sticky top-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="lg:hidden -ml-2 rounded-lg text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-target flex items-center justify-center transition-colors duration-150"
          >
            <Menu className="w-[18px] h-[18px]" strokeWidth={1.5} />
          </button>

          <BrandMark size="sm" subtitle="Buyer marketplace" />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleLanguage}
            className="inline-flex items-center gap-2 h-8 px-2.5 rounded-lg border border-border bg-background hover:bg-muted text-xs text-muted-foreground transition-colors duration-150"
            title="Switch language / భాష మార్చండి"
            aria-label="Switch language"
          >
            <Globe className="w-3.5 h-3.5 text-muted-foreground shrink-0" strokeWidth={1.5} />
            <span className="hidden sm:inline">
              <span className={language === "en" ? "font-medium text-foreground" : "text-muted-foreground"}>EN</span>
              <span className="text-border mx-1">/</span>
              <span className={language === "te" ? "font-medium text-foreground" : "text-muted-foreground"}>తెలుగు</span>
            </span>
            <span className="sm:hidden font-medium text-foreground">
              {language === "en" ? "EN" : "తె"}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="w-8 h-8 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors duration-150"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <Moon className="w-4 h-4" strokeWidth={1.5} />
            )}
          </button>

          <NotificationDropdown />
          <UserDropdown />
        </div>
      </header>

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" className="w-[272px] p-4 flex flex-col bg-sidebar border-sidebar-border z-50">
          <SheetHeader className="pb-4 border-b border-sidebar-border text-left">
            <SheetTitle className="sr-only">AgroSmart AI navigation</SheetTitle>
            <BrandMark size="sm" subtitle="Buyer marketplace" />
          </SheetHeader>
          <div className="flex-1 overflow-y-auto pt-3">
            <ConsumerSidebar isMobile={true} onClose={() => setMobileMenuOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex flex-1 min-w-0">
        <ConsumerSidebar />
        <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8 pb-24">
          <div className="w-full max-w-[1440px] mx-auto">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};

export default ConsumerLayout;
