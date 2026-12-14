import { LogoutAvatar } from "@/molecules/logout-avatar";
import { Toaster } from "@/atoms/toaster";
import { cn } from "@/lib/utils";
import { SideNavBar } from "@/organisms";
import { Outlet } from "react-router-dom";

export const RootLayout = () => {
  return (
    <section className={cn("min-h-screen w-full flex")}>
      {/* sidebar */}
      <div className="bg-blue-800">
        <SideNavBar />
      </div>

      {/* main page */}
      <div className="w-full h-full overflow-x-auto">
        <header className="flex min-h-14 items-center justify-between gap-3 border-b bg-background px-4 py-2">
          <span className="text-sm font-semibold text-blue-800">
            CaseFlow AI
          </span>
          <LogoutAvatar />
        </header>
        <Outlet />
        <Toaster />
      </div>
    </section>
  );
};
