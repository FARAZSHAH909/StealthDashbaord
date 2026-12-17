"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { auth } from "@/lib/firebase/client";
import { formatFullDateTime, formatTimeAgo } from "@/lib/utils/formatters";
import {
  Image as ImageIcon,
  Video,
  Music,
  FileText,
  ExternalLink,
  Search,
  RefreshCw,
  HardDrive,
  Eye,
  Download,
  Settings,
  CheckCircle2,
  AlertTriangle,
  X,
  FolderOpen,
  Layers,
} from "lucide-react";

const PAGE_LIMIT = 10;

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function MegaMediaVaultPage() {
  const [category, setCategory] = useState("all"); // 'all' | 'storage' | 'photos' | 'videos' | 'audios' | 'documents'
  const [storageApp, setStorageApp] = useState("all");
  const [storageApps, setStorageApps] = useState([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ all: 0, photos: 0, videos: 0, audios: 0, documents: 0, storage: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [account, setAccount] = useState(null);

  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [previewItem, setPreviewItem] = useState(null);
  const [idToken, setIdToken] = useState("");

  // MEGA Credentials Modal State
  const [configOpen, setConfigOpen] = useState(false);
  const [megaEmail, setMegaEmail] = useState("");
  const [megaPassword, setMegaPassword] = useState("");
  const [megaFolder, setMegaFolder] = useState("Stealth_Backup");
  const [savingConfig, setSavingConfig] = useState(false);
  const [configMsg, setConfigMsg] = useState(null);

  const loadMoreSentinelRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchMegaPage = useCallback(
    async ({ targetPage = 1, append = false, refresh = false } = {}) => {
      if (append) setLoadingMore(true);
      else setLoadingInitial(true);
      setError(null);

      try {
        const currentToken = auth.currentUser ? await auth.currentUser.getIdToken() : "";
        if (currentToken) setIdToken(currentToken);

        const params = new URLSearchParams({
          page: String(targetPage),
          limit: String(PAGE_LIMIT),
          category,
          storageApp,
          search: debouncedSearch,
        });
        if (refresh) params.set("refresh", "1");

        const res = await fetch(`/api/mega/media?${params.toString()}`, {
          cache: "no-store",
          headers: currentToken ? { Authorization: `Bearer ${currentToken}` } : {},
        });
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || "Unable to fetch MEGA files");
        }

        setConfigured(data.configured !== false);
        setAccount(data.account || null);
        setCounts(data.counts || { all: 0, photos: 0, videos: 0, audios: 0, documents: 0, storage: 0 });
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
        setLoadingInitial(false);
        setLoadingMore(false);
      }
    },
    [category, storageApp, debouncedSearch]
  );

  // Reset to page 1 cleanly whenever category or search changes
  useEffect(() => {
    fetchMegaPage({ targetPage: 1, append: false });
  }, [fetchMegaPage]);

  // Auto-load next 10 items on scroll via IntersectionObserver
  useEffect(() => {
    const el = loadMoreSentinelRef.current;
    if (!el || !hasMore || loadingMore || loadingInitial) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMore && !loadingMore) {
          fetchMegaPage({ targetPage: page + 1, append: true });
        }
      },
      { rootMargin: "180px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, loadingInitial, page, fetchMegaPage]);

  const handleSaveMegaConfig = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    setConfigMsg(null);
    try {
      const currentToken = auth.currentUser ? await auth.currentUser.getIdToken() : "";
      if (currentToken) setIdToken(currentToken);

      const res = await fetch("/api/mega/config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(currentToken ? { Authorization: `Bearer ${currentToken}` } : {}),
        },
        body: JSON.stringify({
          email: megaEmail,
          password: megaPassword,
          folderName: megaFolder || "Stealth_Backup",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to connect MEGA account");
      }
      setConfigMsg({ type: "success", text: `Connected to ${data.email}` });
      setMegaPassword("");
      setTimeout(() => {
        setConfigOpen(false);
        fetchMegaPage({ targetPage: 1, append: false, refresh: true });
      }, 700);
    } catch (err) {
      setConfigMsg({ type: "error", text: err.message });
    } finally {
      setSavingConfig(false);
    }
  };

  const renderCategoryIcon = (cat) => {
    if (cat === "photos") return <ImageIcon className="w-5 h-5 text-emerald-400" />;
    if (cat === "videos") return <Video className="w-5 h-5 text-purple-400" />;
    if (cat === "audios") return <Music className="w-5 h-5 text-amber-400" />;
    return <FileText className="w-5 h-5 text-blue-400" />;
  };

  const tabs = [
    { id: "all", label: "All Files", count: counts.all, icon: Layers },
    { id: "storage", label: "Storage Folder", count: counts.storage || 0, icon: FolderOpen },
    { id: "photos", label: "Photos", count: counts.photos, icon: ImageIcon },
    { id: "videos", label: "Videos", count: counts.videos, icon: Video },
    { id: "audios", label: "Audios", count: counts.audios, icon: Music },
    { id: "documents", label: "Documents", count: counts.documents, icon: FileText },
  ];

  return (
    <DashboardLayout
      title="Media Vault"
      subtitle="Zero-knowledge MEGA storage sync • Lazy-loaded paginated photos, videos, audios & documents"
    >
      <div className="p-3 sm:p-6 space-y-3.5 sm:space-y-5">
        {/* Top MEGA Status Banner */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3.5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 shrink-0 font-bold text-sm">
              M
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white flex flex-wrap items-center gap-2">
                <span>MEGA Cloud Drive</span>
                {configured && account?.email ? (
                  <span className="px-2 py-0.5 text-[11px] font-mono rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    {account.email}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 text-[11px] font-mono rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    Not Configured
                  </span>
                )}
              </h3>
              <p className="text-xs text-[#8696a0] mt-0.5">
                {account && account.spaceTotal > 0
                  ? `Storage: ${formatBytes(account.spaceUsed)} / ${formatBytes(account.spaceTotal)} • Visible Folder: ${account.folderName || "Stealth_Backup"}`
                  : "Loads 10 files per batch dynamically to keep dashboard ultra-fast."}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => fetchMegaPage({ targetPage: 1, append: false, refresh: true })}
              className="px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-medium rounded-xl bg-[#202c33] hover:bg-[#2a3942] border border-[#2a3942] text-slate-200 flex items-center justify-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingInitial ? "animate-spin" : ""}`} />
              <span>Sync</span>
            </button>

            <button
              onClick={() => setConfigOpen(true)}
              className="px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-medium rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 flex items-center justify-center gap-1.5 transition"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Account</span>
            </button>

            <a
              href="https://mega.nz/fm"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-semibold rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-300 flex items-center justify-center gap-1.5 transition"
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>mega.nz</span>
              <ExternalLink className="w-3 h-3 hidden sm:inline" />
            </a>
          </div>
        </div>

        {/* Missing Credentials Callout */}
        {!configured && !loadingInitial && (
          <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-amber-200">Connect Your MEGA Account</h4>
              <p className="text-xs text-amber-100/80">
                Enter your MEGA.nz email and password in Dashboard Settings (or set <code>MEGA_EMAIL</code> &amp; <code>MEGA_PASSWORD</code> env vars) to browse and sync phone photos, videos, audios, and documents.
              </p>
            </div>
            <button
              onClick={() => setConfigOpen(true)}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 transition shrink-0"
            >
              Connect MEGA Now
            </button>
          </div>
        )}

        {/* Separated Category Tabs + Search */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 p-3 sm:p-4 rounded-2xl bg-[#111b21] border border-[#222d34]">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = category === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    setCategory(tab.id);
                    if (tab.id !== "storage") setStorageApp("all");
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-xl flex items-center gap-1.5 whitespace-nowrap transition flex-shrink-0 ${
                    active
                      ? "bg-emerald-500/20 border border-emerald-500/40 text-emerald-300"
                      : "text-[#8696a0] hover:text-white hover:bg-[#202c33] border border-transparent"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-black/30">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#8696a0]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search file name or folder..."
              className="w-full pl-9 pr-4 py-1.5 text-xs bg-[#202c33] border border-[#2a3942] rounded-xl text-slate-100 placeholder-[#8696a0] focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {/* Dedicated Storage Folder App Filter Bar */}
        {category === "storage" && (
          <div className="p-3 rounded-2xl bg-[#111b21] border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs text-emerald-300 font-semibold">
              <FolderOpen className="w-4 h-4 shrink-0" />
              <span>MEGA Storage Folder (File Explorer — Gradual Batches)</span>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                onClick={() => setStorageApp("all")}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-lg whitespace-nowrap transition ${
                  storageApp === "all"
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    : "bg-[#202c33] text-slate-300 hover:text-white"
                }`}
              >
                All Storage Folders
              </button>
              {storageApps.map((appLabel) => (
                <button
                  key={appLabel}
                  onClick={() => setStorageApp(appLabel)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-lg whitespace-nowrap transition ${
                    storageApp === appLabel
                      ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                      : "bg-[#202c33] text-slate-300 hover:text-white"
                  }`}
                >
                  {appLabel}
                </button>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-rose-200">
            <div>
              <span className="font-semibold text-rose-300">MEGA Alert: </span>
              <span>{error}</span>
              <span className="block text-[11px] text-rose-200/80 mt-0.5">
                Queued files stay safely on monitored phones and auto-resume as soon as a working MEGA account is connected.
              </span>
            </div>
            <button
              onClick={() => setConfigOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 font-semibold whitespace-nowrap self-start sm:self-center transition"
            >
              Switch MEGA Account
            </button>
          </div>
        )}

        {/* Instagram-Style Lazy-Loaded Media Grid */}
        {loadingInitial ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-square sm:aspect-auto sm:h-56 rounded-2xl bg-[#111b21] border border-[#222d34] animate-pulse"
              />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 sm:p-12 rounded-2xl bg-[#111b21] border border-[#222d34] text-center space-y-2">
            <FolderOpen className="w-10 h-10 text-[#8696a0] mx-auto opacity-70" />
            <p className="text-sm font-medium text-white">No files found in this category</p>
            <p className="text-xs text-[#8696a0]">
              Once the Android app syncs online batches (20 photos / 10 videos &amp; docs every 5 min), files will appear here automatically.
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
              {items.map((item) => {
                const authSuffix = idToken ? `?auth=${encodeURIComponent(idToken)}` : "";
                const fileUrl = `/api/mega/file/${encodeURIComponent(item.nodeId)}${authSuffix}`;
                const downloadUrl = `/api/mega/file/${encodeURIComponent(item.nodeId)}?download=1${idToken ? `&auth=${encodeURIComponent(idToken)}` : ""}`;
                const isPhoto = item.category === "photos" && !item.name.endsWith(".enc");

                return (
                  <div
                    key={item.nodeId}
                    className="rounded-2xl bg-[#111b21] border border-[#222d34] hover:border-emerald-500/40 transition overflow-hidden flex flex-col justify-between"
                  >
                    {/* Visual Thumbnail / Type Stage */}
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      className="relative w-full aspect-square sm:aspect-auto sm:h-44 bg-[#0b141a] flex items-center justify-center overflow-hidden group text-left"
                    >
                      {isPhoto ? (
                        <img
                          src={fileUrl}
                          alt={item.name}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-2 text-[#8696a0] group-hover:text-white transition">
                          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[#202c33] border border-[#2a3942] flex items-center justify-center">
                            {renderCategoryIcon(item.category)}
                          </div>
                          <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-[#202c33] text-slate-300">
                            {item.ext}
                          </span>
                        </div>
                      )}

                      <span className="absolute top-2 right-2 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-mono rounded bg-black/70 text-slate-200 backdrop-blur-sm">
                        {formatBytes(item.size)}
                      </span>
                    </button>

                    {/* Metadata Footer */}
                    <div className="p-2.5 sm:p-3.5 space-y-2">
                      <div>
                        <h4 className="text-[11px] sm:text-xs font-semibold text-white truncate" title={item.name}>
                          {item.name}
                        </h4>
                        <div className="flex items-center justify-between gap-1.5 mt-0.5">
                          <p className="text-[10px] sm:text-[11px] text-[#8696a0] truncate">
                            {formatTimeAgo(item.timestamp)}
                          </p>
                          {item.isStorage && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 truncate max-w-[110px]">
                              Storage · {item.storageApp || "Files"}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="pt-1.5 sm:pt-2 border-t border-[#222d34] flex items-center justify-between gap-1.5">
                        <button
                          onClick={() => setPreviewItem(item)}
                          className="flex-1 justify-center px-2 py-1.5 text-[10px] sm:text-[11px] font-medium rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-slate-200 flex items-center gap-1 transition"
                        >
                          <Eye className="w-3 h-3 text-emerald-400" />
                          <span>View</span>
                        </button>

                        <a
                          href={downloadUrl}
                          download={item.name}
                          className="flex-1 justify-center px-2 py-1.5 text-[10px] sm:text-[11px] font-medium rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 flex items-center gap-1 transition"
                        >
                          <Download className="w-3 h-3" />
                          <span>Save</span>
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination / Infinite Scroll Sentinel */}
            <div
              ref={loadMoreSentinelRef}
              className="py-4 flex flex-col items-center justify-center gap-2"
            >
              <p className="text-xs text-[#8696a0]">
                Showing {items.length} of {total} items
              </p>
              {hasMore && (
                <button
                  onClick={() => fetchMegaPage({ targetPage: page + 1, append: true })}
                  disabled={loadingMore}
                  className="px-5 py-2 text-xs font-semibold rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-50 border border-emerald-500/40 text-emerald-300 transition"
                >
                  {loadingMore ? "Loading next 10..." : "Load More (Next 10)"}
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Inline Media Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-[#111b21] border border-[#2a3942] overflow-hidden shadow-2xl">
            <div className="p-4 bg-[#202c33] border-b border-[#2a3942] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-white truncate">{previewItem.name}</h3>
                <p className="text-[11px] text-[#8696a0]">
                  {formatBytes(previewItem.size)} • {formatFullDateTime(previewItem.timestamp)}
                </p>
              </div>
              <button
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg bg-[#111b21] text-[#8696a0] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 bg-[#0b141a] flex items-center justify-center max-h-[70vh] overflow-auto">
              {previewItem.category === "photos" && !previewItem.name.endsWith(".enc") ? (
                <img
                  src={`/api/mega/file/${encodeURIComponent(previewItem.nodeId)}${idToken ? `?auth=${encodeURIComponent(idToken)}` : ""}`}
                  alt={previewItem.name}
                  className="max-h-[62vh] rounded-xl object-contain"
                />
              ) : previewItem.category === "videos" ? (
                <video
                  src={`/api/mega/file/${encodeURIComponent(previewItem.nodeId)}${idToken ? `?auth=${encodeURIComponent(idToken)}` : ""}`}
                  controls
                  autoPlay
                  className="w-full max-h-[62vh] rounded-xl"
                />
              ) : previewItem.category === "audios" ? (
                <div className="w-full py-10 px-4 flex flex-col items-center gap-4">
                  <Music className="w-12 h-12 text-amber-400" />
                  <audio
                    src={`/api/mega/file/${encodeURIComponent(previewItem.nodeId)}${idToken ? `?auth=${encodeURIComponent(idToken)}` : ""}`}
                    controls
                    autoPlay
                    className="w-full max-w-md"
                  />
                </div>
              ) : (
                <div className="py-10 text-center space-y-3">
                  <FileText className="w-12 h-12 text-blue-400 mx-auto" />
                  <p className="text-xs text-[#8696a0]">
                    Document preview ready for direct download or browser view.
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <a
                      href={`/api/mega/file/${encodeURIComponent(previewItem.nodeId)}${idToken ? `?auth=${encodeURIComponent(idToken)}` : ""}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 text-xs font-semibold rounded-xl bg-blue-500/20 border border-blue-500/40 text-blue-300"
                    >
                      Open in Browser
                    </a>
                    <a
                      href={`/api/mega/file/${encodeURIComponent(previewItem.nodeId)}?download=1${idToken ? `&auth=${encodeURIComponent(idToken)}` : ""}`}
                      download={previewItem.name}
                      className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300"
                    >
                      Download File
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MEGA Account Connection Modal */}
      {configOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#111b21] border border-[#2a3942] overflow-hidden shadow-2xl">
            <div className="p-4 bg-[#202c33] border-b border-[#2a3942] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Connect MEGA Cloud Storage</h3>
              <button
                onClick={() => setConfigOpen(false)}
                className="p-1.5 rounded-lg bg-[#111b21] text-[#8696a0] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMegaConfig} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#8696a0] mb-1">MEGA Email</label>
                <input
                  type="email"
                  required
                  value={megaEmail}
                  onChange={(e) => setMegaEmail(e.target.value)}
                  placeholder="your-email@example.com"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#202c33] border border-[#2a3942] text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#8696a0] mb-1">MEGA Password</label>
                <input
                  type="password"
                  required
                  value={megaPassword}
                  onChange={(e) => setMegaPassword(e.target.value)}
                  placeholder="Enter MEGA account password"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#202c33] border border-[#2a3942] text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#8696a0] mb-1">
                  Visible Folder Name (or type <code>root</code>)
                </label>
                <input
                  type="text"
                  value={megaFolder}
                  onChange={(e) => setMegaFolder(e.target.value)}
                  placeholder="Stealth_Backup"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#202c33] border border-[#2a3942] text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              {configMsg && (
                <div
                  className={`p-2.5 rounded-xl text-xs ${
                    configMsg.type === "success"
                      ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                      : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                  }`}
                >
                  {configMsg.text}
                </div>
              )}

              <button
                type="submit"
                disabled={savingConfig}
                className="w-full py-2.5 text-xs font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 transition"
              >
                {savingConfig ? "Verifying & Connecting MEGA..." : "Save & Connect MEGA"}
              </button>
            </form>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
