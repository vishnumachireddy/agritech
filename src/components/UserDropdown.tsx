import { useNavigate } from "react-router-dom";
import { User, LogOut } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const UserDropdown = () => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await signOut();
    navigate("/auth/login");
  };

  const initials = (user?.full_name || user?.email || "U").charAt(0).toUpperCase();
  const profilePath = "/profile";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="w-8 h-8 rounded-lg border border-border bg-secondary hover:bg-muted text-foreground flex items-center justify-center text-xs font-medium transition-colors duration-150"
        >
          {initials}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 p-1">
        {user?.email && (
          <>
            <div className="px-2.5 py-2">
              <p className="text-[13px] font-medium text-foreground truncate">{user.full_name || "Account"}</p>
              <p className="text-xs text-muted-foreground truncate">{user.email}</p>
            </div>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onClick={() => navigate(profilePath)} className="rounded-md text-[13px]">
          <User className="w-4 h-4 mr-2 text-muted-foreground" strokeWidth={1.5} /> Profile
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={handleLogout} className="rounded-md text-[13px] text-destructive focus:text-destructive">
          <LogOut className="w-4 h-4 mr-2" strokeWidth={1.5} /> Logout
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default UserDropdown;
