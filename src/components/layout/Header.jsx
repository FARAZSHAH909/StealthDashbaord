"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useKeyVault } from "@/lib/encryption/KeyVaultContext";
import { HARDENED_ROUTES, REVERSE_ROUTE_MAP } from "@/lib/security/routesConfig";
import { Lock, Unlock, Menu, Smartphone, Eye, FolderOpen, Mail } from "lucide-react";

export default function Header({
  title = "Overview",
  subtitle,
  devices = [],
  selectedDeviceId,
  onSelectDevice,
  onOpenKeyModal,
  onToggleSidebar,
}) {
  const pathname = usePathname();
  const { isUnlocked, keyFingerprint } = useKeyVault();
  const isScreenMonitorActive =
    pathname === HARDENED_ROUTES.ACCESSIBILITY_MONITOR ||
    REVERSE_ROUTE_MAP[pathname] === HARDENED_ROUTES.ACCESSIBILITY_MONITOR ||
    pathname?.includes("/dashboard/accessibility");
  const isStorageActive =
    pathname === HARDENED_ROUTES.STORAGE_VAULT ||
    REVERSE_ROUTE_MAP[pathname] === HARDENED_ROUTES.STORAGE_VAULT ||
    pathname?.includes("/dashboard/storage");
  const isGoogleActive =
    pathname === HARDENED_ROUTES.GOOGLE_WORKSPACE ||
    REVERSE_ROUTE_MAP[pathname] === HARDENED_ROUTES.GOOGLE_WORKSPACE ||
    pathname?.includes("/dashboard/google");

  return (
    <header className="h-14 sm:h-16 px-3 sm:px-6 bg-[#111b21]/95 backdrop-blur-md border-b border-[#222d34] flex items-center justify-between gap-2 z-20 flex-shrink-0">
      {/* Title & Mobile Toggle */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          onClick={onToggleSidebar}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-1 text-slate-300 hover:text-white rounded-xl hover:bg-[#202c33] active:scale-95 transition flex-shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <h2 className="text-sm sm:text-lg font-bold text-slate-100 flex items-center gap-2 truncate">
            <span className="truncate">{title}</span>
            <span
              className="inline-flex items-center gap-1.5 text-[10px] font-mono px-1.5 sm:px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex-shrink-0"
              title="Live Firebase RTDB Sync"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="hidden sm:inline">LIVE RTDB</span>
            </span>
          </h2>
          {subtitle && (
            <p className="text-xs text-[#8696a0] hidden md:block truncate">
              {subtitle}
            </p>
          )}
        </div>
      </div>

      {/* Controls: Screen Monitor Header Link (desktop/tablet), Device selector & Vault button */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 flex-shrink-0">
        <Link
          href={HARDENED_ROUTES.ACCESSIBILITY_MONITOR}
          className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition shadow-xs ${
            isScreenMonitorActive
              ? "bg-cyan-500/20 border-cyan-500/40 text-cyan-300"
              : "bg-[#202c33] border-[#2a3942] text-slate-200 hover:border-cyan-500/40 hover:text-cyan-300"
          }`}
          title="Open Full Screen Accessibility Monitor"
        >
          <Eye className="w-3.5 h-3.5 text-cyan-400" />
          <span>Screen Monitor</span>
        </Link>

        <Link
          href={HARDENED_ROUTES.STORAGE_VAULT}
          className={`hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition shadow-xs ${
            isStorageActive
              ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
              : "bg-[#202c33] border-[#2a3942] text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300"
          }`}
          title="Open Storage Explorer Index (Counts & Names)"
        >
          <FolderOpen className="w-3.5 h-3.5 text-emerald-400" />
          <span>Storage</span>
        </Link>

        <Link
          href={HARDENED_ROUTES.GOOGLE_WORKSPACE}
          className={`hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition shadow-xs ${
            isGoogleActive
              ? "bg-rose-500/20 border-rose-500/40 text-rose-300"
              : "bg-[#202c33] border-[#2a3942] text-slate-200 hover:border-rose-500/40 hover:text-rose-300"
          }`}
          title="Open Client Email (Gmail) & Google Drive"
        >
          <Mail className="w-3.5 h-3.5 text-rose-400" />
          <span>Email &amp; Drive</span>
        </Link>

        {/* Device selector */}
        {devices.length > 0 && (
          <div className="flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-xl bg-[#202c33] border border-[#2a3942] text-xs max-w-[118px] sm:max-w-none">
            <Smartphone className="w-3.5 h-3.5 text-emerald-400 hidden sm:inline flex-shrink-0" />
            <select
              value={selectedDeviceId || "all"}
              onChange={(e) => onSelectDevice(e.target.value === "all" ? null : e.target.value)}
              className="bg-transparent text-slate-200 text-[11px] sm:text-xs focus:outline-none cursor-pointer truncate w-full"
            >
              <option value="all" className="bg-[#111b21]">
                All ({devices.length})
              </option>
              {devices.map((d) => (
                <option key={String(d)} value={String(d)} className="bg-[#111b21]">
                  {String(d).slice(0, 8)}...
                </option>
              ))}
            </select>
          </div>
        )}

        {/* In-Memory Key Vault pill */}
        <button
          onClick={onOpenKeyModal}
          className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold border transition shadow-xs flex-shrink-0 ${
            isUnlocked
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20"
              : "bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20"
          }`}
          title="Click to manage transient in-memory AES-256 decryption key"
        >
          {isUnlocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          <span className="hidden md:inline">
            {isUnlocked ? `Vault Active (${keyFingerprint})` : "Key Vault Locked"}
          </span>
        </button>
      </div>
    </header>
  );
}

