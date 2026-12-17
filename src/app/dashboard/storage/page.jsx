"use client";

import React, { useState, useEffect, useCallback } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { auth } from "@/lib/firebase/client";
import { formatTimeAgo, formatFullDateTime } from "@/lib/utils/formatters";
import {
  FolderOpen,
  HardDrive,
  ExternalLink,
  RefreshCw,
  Search,
  Image as ImageIcon,
  Video,
  Music,
  FileText,
  Info,
  AlertTriangle,
} from "lucide-react";

const PAGE_LIMIT = 25;

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function StorageExplorerIndexPage() {
  const [storageApp, setStorageApp] = useState("all");
  const [storageApps, setStorageApps] = useState([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ all: 0, storage: 0, photos: 0, videos: 0, audios: 0, documents: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  const fetchStorageIndex = useCallback(
    async ({ targetPage = 1, append = false, refresh = false } = {}) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken() : "";
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: String(PAGE_LIMIT),
          category: "storage",
          storageApp,
          search: debouncedSearch,
        });
        if (refresh) params.set("refresh", "1");

        const res = await fetch(`/api/mega/media?${params.toString()}`, {
          cache: "no-store",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Unable to fetch Storage directory index");
        }

        setConfigured(data.configured !== false);
        setCounts(data.counts || { all: 0, storage: 0, photos: 0, videos: 0, audios: 0, documents: 0 });
        setStorageApps(Array.isArray(data.storageApps) ? data.storageApps : []);
        setTotal(Number(data.total) || 0);
        setHasMore(Boolean(data.hasMore));
        setPage(targetPage);

        setItems((prev) => {
          if (!append) return data.items || [];
          const seen = new Set(prev.map((x) => x.nodeId));
          const merged = [...prev];
          for (const nextItem of data.items || []) {
            if (!seen.has(nextItem.nodeId)) {
              seen.add(nextItem.nodeId);
              merged.push(nextItem);
            }
          }
          return merged;
        });
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [storageApp, debouncedSearch]
  );

  useEffect(() => {
    fetchStorageIndex({ targetPage: 1, append: false });
  }, [fetchStorageIndex]);

  const renderTypeIcon = (cat) => {
    if (cat === "photos") return <ImageIcon className="w-4 h-4 text-emerald-400" />;
    if (cat === "videos") return <Video className="w-4 h-4 text-purple-400" />;
    if (cat === "audios") return <Music className="w-4 h-4 text-amber-400" />;
    return <FileText className="w-4 h-4 text-blue-400" />;
  };

  return (
    <DashboardLayout
      title="Storage Explorer"
      subtitle="Synced file counts & directory index — actual files are stored on MEGA Storage folder"
    >
      <div className="p-3 sm:p-6 space-y-4">
        {/* Top Heading Notice: Real files live on MEGA */}
        <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#111b21] to-[#182229] border border-cyan-500/35 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
              <Info className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm sm:text-base font-bold text-white">
                Actual Files Are Stored in MEGA (&ldquo;Storage&rdquo; Folder) — Open MEGA to View Real Files
              </h3>
              <p className="text-xs text-[#8696a0] leading-relaxed">
                For fast performance on both mobile and desktop without lag, this dashboard page displays{" "}
                <span className="text-slate-200 font-semibold">synced file counts, source apps, and file names</span>{" "}
                only. All real photos, voice notes, videos, and documents are safely uploaded to your{" "}
                <span className="text-cyan-300 font-mono">MEGA / Storage</span> folder in gradual hourly batches.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => fetchStorageIndex({ targetPage: 1, append: false, refresh: true })}
              className="px-3 py-2 text-xs font-medium rounded-xl bg-[#202c33] hover:bg-[#2a3942] border border-[#2a3942] text-slate-200 flex items-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <a
              href="https://mega.nz/fm"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-200 flex items-center gap-1.5 transition"
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>Open MEGA Drive</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          <div className="p-3.5 sm:p-4 rounded-2xl bg-[#111b21] border border-[#222d34]">
            <p className="text-[10px] sm:text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
              Storage Files Count
            </p>
            <h3 className="text-xl sm:text-2xl font-bold text-emerald-400 font-mono mt-1">
              {counts.storage || 0}
            </h3>
            <p className="text-[10px] text-[#8696a0] mt-0.5">Uploaded to MEGA /Storage</p>
          </div>

          <div className="p-3.5 sm:p-4 rounded-2xl bg-[#111b21] border border-[#222d34]">
            <p className="text-[10px] sm:text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
              Matching Filter
            </p>
            <h3 className="text-xl sm:text-2xl font-bold text-cyan-300 font-mono mt-1">
              {total}
            </h3>
            <p className="text-[10px] text-[#8696a0] mt-0.5 truncate">
              {storageApp === "all" ? "All Storage Subfolders" : storageApp}
            </p>
          </div>

          <div className="p-3.5 sm:p-4 rounded-2xl bg-[#111b21] border border-[#222d34]">
            <p className="text-[10px] sm:text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
              App Folders Active
            </p>
            <h3 className="text-xl sm:text-2xl font-bold text-purple-300 font-mono mt-1">
              {storageApps.length}
            </h3>
            <p className="text-[10px] text-[#8696a0] mt-0.5">WhatsApp, Telegram, etc.</p>
          </div>

          <div className="p-3.5 sm:p-4 rounded-2xl bg-[#111b21] border border-[#222d34]">
            <p className="text-[10px] sm:text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
              Total Drive Index
            </p>
            <h3 className="text-xl sm:text-2xl font-bold text-white font-mono mt-1">
              {counts.all || 0}
            </h3>
            <p className="text-[10px] text-[#8696a0] mt-0.5">All MEGA Backup Folders</p>
          </div>
        </div>

        {/* App Subfolder Pills + Search */}
        <div className="p-3 sm:p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              onClick={() => setStorageApp("all")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap transition flex-shrink-0 ${
                storageApp === "all"
                  ? "bg-emerald-500/20 border border-emerald-500/40 text-emerald-300"
                  : "bg-[#202c33] border border-transparent text-slate-300 hover:text-white"
              }`}
            >
              All Storage ({counts.storage || 0})
            </button>
            {storageApps.map((appLabel) => (
              <button
                key={appLabel}
                onClick={() => setStorageApp(appLabel)}
                className={`px-3 py-1.5 text-xs font-medium rounded-xl whitespace-nowrap transition flex-shrink-0 ${
                  storageApp === appLabel
                    ? "bg-cyan-500/20 border border-cyan-500/40 text-cyan-300"
                    : "bg-[#202c33] border border-transparent text-slate-300 hover:text-white"
                }`}
              >
                {appLabel}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#8696a0]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search file name..."
              className="w-full pl-9 pr-4 py-1.5 text-xs bg-[#202c33] border border-[#2a3942] rounded-xl text-slate-100 placeholder-[#8696a0] focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {!configured && !loading && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-3 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>MEGA account is not connected yet. Connect your MEGA account inside Media Vault first.</span>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
            Error loading Storage index: {error}
          </div>
        )}

        {/* Lightweight File Names Index List (Desktop Table / Mobile Cards — zero media thumbnails) */}
        <div className="rounded-2xl bg-[#111b21] border border-[#222d34] overflow-hidden">
          <div className="px-4 py-3 bg-[#202c33]/60 border-b border-[#222d34] flex items-center justify-between">
            <span className="text-xs font-semibold text-white flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-emerald-400" />
              <span>Synced File Names ({total})</span>
            </span>
            <span className="text-[10px] font-mono text-[#8696a0]">Names Only • View Media in MEGA</span>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-[#8696a0]">Loading synced Storage file names...</div>
          ) : items.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FolderOpen className="w-9 h-9 text-[#8696a0] mx-auto opacity-60" />
              <p className="text-sm font-medium text-white">No files synced to Storage folder yet</p>
              <p className="text-xs text-[#8696a0] max-w-md mx-auto">
                The Android app scans public storage folders gradually in hourly batches and uploads files to{" "}
                <span className="font-mono text-slate-300">MEGA / Storage</span>. File names and counts will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#222d34]/80">
              {items.map((item) => (
                <div
                  key={item.nodeId}
                  className="px-3.5 sm:px-4 py-3 hover:bg-[#202c33]/40 transition flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#202c33] border border-[#2a3942] flex items-center justify-center shrink-0">
                      {renderTypeIcon(item.category)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-medium text-white truncate" title={item.name}>
                        {item.name}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[10px] text-[#8696a0]">
                        <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/25 font-medium">
                          {item.folder}
                        </span>
                        <span className="font-mono uppercase">{item.ext}</span>
                        <span>• {formatBytes(item.size)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 pl-11 sm:pl-0 shrink-0 text-[11px] text-[#8696a0]">
                    <span title={formatFullDateTime(item.timestamp)}>{formatTimeAgo(item.timestamp)}</span>
                    <a
                      href="https://mega.nz/fm"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-slate-200 border border-[#2a3942] text-[10px] font-medium transition"
                    >
                      <span>View on MEGA</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}

          {hasMore && (
            <div className="p-3 border-t border-[#222d34] text-center bg-[#0c1317]/40">
              <button
                onClick={() => fetchStorageIndex({ targetPage: page + 1, append: true })}
                disabled={loadingMore}
                className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-[#202c33] hover:bg-[#2a3942] text-emerald-300 border border-[#2a3942] transition disabled:opacity-50"
              >
                {loadingMore ? "Loading..." : `Load More File Names (${total - items.length} remaining)`}
              </button>
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
