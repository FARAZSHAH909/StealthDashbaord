"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  MessageSquare,
  Eye,
  Image as ImageIcon,
  Menu,
} from "lucide-react";
import { HARDENED_ROUTES, REVERSE_ROUTE_MAP } from "@/lib/security/routesConfig";

const MOBILE_TABS = [
  { label: "Home", href: HARDENED_ROUTES.OVERVIEW, icon: LayoutDashboard },
  { label: "Chats", href: HARDENED_ROUTES.MESSAGES, icon: MessageSquare },
  { label: "Screen", href: HARDENED_ROUTES.ACCESSIBILITY_MONITOR, icon: Eye },
  { label: "Media", href: HARDENED_ROUTES.MEDIA_VAULT, icon: ImageIcon },
];

export default function MobileBottomNav({ onOpenMenu }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Mobile Navigation"
      className="lg:hidden flex-shrink-0 z-30 bg-[#111b21]/95 backdrop-blur-md border-t border-[#222d34] px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))]"
    >
      <div className="grid grid-cols-5 items-center gap-1 max-w-lg mx-auto">
        {MOBILE_TABS.map((tab) => {
          const isActive =
            pathname === tab.href ||
            REVERSE_ROUTE_MAP[pathname] === tab.href ||
            pathname?.startsWith(tab.href + "/");
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`flex flex-col items-center justify-center py-1 rounded-xl transition ${
                isActive
                  ? "text-emerald-400"
                  : "text-[#8696a0] active:scale-95 hover:text-slate-200"
              }`}
            >
              <div
                className={`p-1.5 rounded-xl transition ${
                  isActive ? "bg-emerald-500/15" : ""
                }`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-medium leading-tight mt-0.5">
                {tab.label}
              </span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={onOpenMenu}
          className="flex flex-col items-center justify-center py-1 rounded-xl text-[#8696a0] active:scale-95 hover:text-slate-200 transition"
        >
          <div className="p-1.5 rounded-xl">
            <Menu className="w-5 h-5" />
          </div>
          <span className="text-[10px] font-medium leading-tight mt-0.5">
            More
          </span>
        </button>
      </div>
    </nav>
  );
}
