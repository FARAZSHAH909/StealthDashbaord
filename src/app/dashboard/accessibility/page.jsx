"use client";

import React, { useState, useMemo, useEffect } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAccessibilityData } from "@/hooks/useAccessibilityData";
import { groupThreadsByApp } from "@/lib/accessibility/accessibilityParser";
import { formatFullDateTime, formatTimeAgo, getAppMeta } from "@/lib/utils/formatters";
import {
  Eye,
  Smartphone,
  Search,
  Layers,
  MousePointerClick,
  Type,
  Clock,
  Wifi,
  WifiOff,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  ShieldAlert,
  Image as ImageIcon,
  MessageSquare,
  Code2,
  PenLine,
  Phone,
  Heart,
  Play,
  Filter,
  SlidersHorizontal,
  Sparkles,
  ArrowLeft,
} from "lucide-react";

const INITIAL_THREAD_LIMIT = 35;
const INITIAL_ITEM_LIMIT = 80;

export default function AccessibilityMonitorPage() {
  const { threads, records, deviceStatuses, stats, loading, wsConnected, error } =
    useAccessibilityData();

  const [search, setSearch] = useState("");
  const [selectedDevice, setSelectedDevice] = useState("all");
  const [selectedApp, setSelectedApp] = useState("all");
  const [categoryTab, setCategoryTab] = useState("all"); // "all" | "chat" | "social_video" | "other"
  const [inspectorTab, setInspectorTab] = useState("readable"); // "readable" | "noise" | "controls" | "raw"
  const [selectedThreadKey, setSelectedThreadKey] = useState(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [threadLimit, setThreadLimit] = useState(INITIAL_THREAD_LIMIT);
  const [itemLimit, setItemLimit] = useState(INITIAL_ITEM_LIMIT);
  const [copiedId, setCopiedId] = useState(null);

  const deviceOptions = useMemo(() => {
    const ids = new Set([
      ...threads.map((t) => t.deviceId),
      ...deviceStatuses.map((s) => s.deviceId),
    ]);
    return Array.from(ids);
  }, [threads, deviceStatuses]);

  const appOptions = useMemo(() => {
    return Array.from(new Set(threads.map((t) => t.appPackage))).sort();
  }, [threads]);

  const appGroups = useMemo(() => {
    const deviceScoped =
      selectedDevice === "all"
        ? threads
        : threads.filter((t) => t.deviceId === selectedDevice);
    return groupThreadsByApp(deviceScoped);
  }, [threads, selectedDevice]);

  const screenTypeLabel = (type) => {
    if (type === "chat_thread") return "Chat";
    if (type === "inbox_list") return "Inbox";
    if (type === "social_feed") return "Feed/Video";
    if (type === "browser_page") return "Web";
    return "Screen";
  };

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return threads.filter((t) => {
      if (selectedDevice !== "all" && t.deviceId !== selectedDevice) return false;
      if (selectedApp !== "all" && t.appPackage !== selectedApp) return false;
      if (categoryTab === "chat" && !t.isChatScreen && t.category !== "chat") return false;
      if (categoryTab === "social_video" && t.category !== "social_video") return false;
      if (categoryTab === "other" && (t.category === "chat" || t.category === "social_video")) {
        return false;
      }

      if (!q) return true;
      const meta = getAppMeta(t.appPackage);
      const inItems = t.stitchedItems.some((it) => it.text.toLowerCase().includes(q));
      const inNoise = t.noiseItems.some((nz) => nz.text.toLowerCase().includes(q));

      return (
        t.contactName.toLowerCase().includes(q) ||
        t.phoneNumber.toLowerCase().includes(q) ||
        t.windowTitle.toLowerCase().includes(q) ||
        t.appPackage.toLowerCase().includes(q) ||
        meta.name.toLowerCase().includes(q) ||
        t.previewLine.toLowerCase().includes(q) ||
        inItems ||
        inNoise
      );
    });
  }, [threads, search, selectedDevice, selectedApp, categoryTab]);

  const visibleThreads = useMemo(
    () => filteredThreads.slice(0, threadLimit),
    [filteredThreads, threadLimit]
  );

  useEffect(() => {
    setItemLimit(INITIAL_ITEM_LIMIT);
  }, [selectedThreadKey]);

  useEffect(() => {
    if (filteredThreads.length === 0) {
      setSelectedThreadKey(null);
      return;
    }
    const exists = filteredThreads.some((t) => t.threadKey === selectedThreadKey);
    if (!exists) {
      setSelectedThreadKey(filteredThreads[0].threadKey);
    }
  }, [filteredThreads, selectedThreadKey]);

  const activeThread = useMemo(() => {
    if (!filteredThreads.length) return null;
    return filteredThreads.find((t) => t.threadKey === selectedThreadKey) || filteredThreads[0];
  }, [filteredThreads, selectedThreadKey]);

  const displayedItems = useMemo(() => {
    if (!activeThread) return [];
    const items = activeThread.stitchedItems;
    if (items.length <= itemLimit) return items;
    return items.slice(items.length - itemLimit);
  }, [activeThread, itemLimit]);

  const handleCopyThread = async (thread) => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(
          {
            deviceId: thread.deviceId,
            deviceModel: thread.deviceModel,
            appPackage: thread.appPackage,
            contactName: thread.contactName,
            phoneNumber: thread.phoneNumber,
            windowTitle: thread.windowTitle,
            engagement: thread.engagement,
            cleanItems: thread.stitchedItems,
            filteredNoise: thread.noiseItems,
            buttons: thread.buttons,
          },
          null,
          2
        )
      );
      setCopiedId(thread.threadKey);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <DashboardLayout
      title="Screen Monitor"
      subtitle="Filtered, thread-merged live feed — messages, replies, phone numbers, videos & likes separated from UI noise"
    >
      <div className="p-3 sm:p-6 space-y-3.5 sm:space-y-5">
        {/* Top Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center border ${
                wsConnected
                  ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                  : "bg-amber-500/10 border-amber-500/20 text-amber-400"
              }`}
            >
              {wsConnected ? <Wifi className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
                Live Stream
              </p>
              <h3 className={`text-sm font-bold ${wsConnected ? "text-emerald-400" : "text-amber-400"}`}>
                {wsConnected ? "Connected" : "Syncing..."}
              </h3>
              <p className="text-[10px] text-[#8696a0]">
                {stats.activeDevices}/{stats.uniqueDevices} devices active
              </p>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
                Organized Threads
              </p>
              <h3 className="text-xl font-bold text-white font-mono">{stats.totalThreads}</h3>
              <p className="text-[10px] text-[#8696a0]">from {stats.totalEvents} snapshots</p>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
                Apps Active
              </p>
              <h3 className="text-xl font-bold text-white font-mono">{stats.uniqueApps}</h3>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
                Signal vs Noise
              </p>
              <h3 className="text-sm font-bold text-white font-mono">
                {stats.totalCleanLines} clean · {stats.totalNoiseLines} UI
              </h3>
            </div>
          </div>
        </div>

        {/* Live Device Accessibility Status Bar */}
        {deviceStatuses.length > 0 && (
          <div className="p-3.5 rounded-2xl bg-[#111b21] border border-[#222d34]">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8696a0] mb-2.5 flex items-center gap-2">
              <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
              <span>Live Device Screen Status</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {deviceStatuses.map((st) => (
                <div
                  key={st.deviceId}
                  className="p-2.5 rounded-xl bg-[#202c33]/60 border border-[#2a3942] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full flex-shrink-0 ${
                          st.loggingActive ? "bg-emerald-400 animate-pulse" : "bg-rose-400"
                        }`}
                      />
                      <span className="text-xs font-semibold text-white truncate">
                        {st.deviceModel}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8696a0] truncate mt-0.5">
                      {st.activePackage
                        ? `Using ${getAppMeta(st.activePackage).name}`
                        : st.reason || "Idle / Screen Off"}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-semibold ${
                        st.loggingActive
                          ? "bg-emerald-500/15 text-emerald-400"
                          : "bg-rose-500/15 text-rose-400"
                      }`}
                    >
                      {st.loggingActive ? "LIVE" : "PAUSED"}
                    </span>
                    <div className="text-[10px] text-[#8696a0] mt-0.5">
                      {st.updatedAt ? formatTimeAgo(st.updatedAt) : "—"}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Search, Device/App & Category Controls */}
        <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#8696a0]" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setThreadLimit(INITIAL_THREAD_LIMIT);
                }}
                placeholder="Search contact, phone, message, video, or likes..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#202c33] border border-[#2a3942] rounded-xl text-slate-100 placeholder-[#8696a0] focus:outline-none focus:border-emerald-500"
              />
            </div>

            <select
              value={selectedDevice}
              onChange={(e) => setSelectedDevice(e.target.value)}
              className="px-3 py-1.5 text-xs bg-[#202c33] border border-[#2a3942] rounded-xl text-slate-200 focus:outline-none"
            >
              <option value="all">All Devices ({deviceOptions.length})</option>
              {deviceOptions.map((d) => (
                <option key={d} value={d}>
                  Device: {d.slice(0, 12)}
                </option>
              ))}
            </select>

            <select
              value={selectedApp}
              onChange={(e) => setSelectedApp(e.target.value)}
              className="px-3 py-1.5 text-xs bg-[#202c33] border border-[#2a3942] rounded-xl text-slate-200 focus:outline-none"
            >
              <option value="all">All Apps ({appOptions.length})</option>
              {appOptions.map((pkg) => (
                <option key={pkg} value={pkg}>
                  {getAppMeta(pkg).name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 bg-[#202c33] border border-[#2a3942] rounded-xl p-1 overflow-x-auto no-scrollbar w-full xl:w-auto">
            {[
              { id: "all", label: `All (${threads.length})` },
              { id: "chat", label: "Chats" },
              { id: "social_video", label: "Video & Social" },
              { id: "other", label: "Other Apps" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => {
                  setCategoryTab(tab.id);
                  setThreadLimit(INITIAL_THREAD_LIMIT);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition ${
                  categoryTab === tab.id
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    : "text-[#8696a0] hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Exact App-Wise Organization Pills (Never mixes WhatsApp / WhatsApp Business / Gmail / YouTube) */}
        {appGroups.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              onClick={() => {
                setSelectedApp("all");
                setThreadLimit(INITIAL_THREAD_LIMIT);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition flex-shrink-0 ${
                selectedApp === "all"
                  ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                  : "bg-[#111b21] border-[#222d34] text-[#8696a0] hover:text-white"
              }`}
            >
              All Apps ({threads.length})
            </button>
            {appGroups.map((grp) => {
              const meta = getAppMeta(grp.appPackage);
              const active = selectedApp === grp.appPackage;
              return (
                <button
                  key={grp.appPackage}
                  onClick={() => {
                    setSelectedApp(grp.appPackage);
                    setThreadLimit(INITIAL_THREAD_LIMIT);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap border flex items-center gap-1.5 transition flex-shrink-0 ${
                    active
                      ? "bg-[#202c33] border-emerald-500/50 text-white"
                      : "bg-[#111b21] border-[#222d34] text-slate-300 hover:bg-[#202c33]/60"
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${meta.color}`} />
                  <span>{meta.name}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/30 text-[#8696a0]">
                    {grp.threadCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Meta-Style Split Workspace: Merged Threads List + Clean Signal Canvas */}
        {loading && records.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#111b21] border border-[#222d34] text-center text-xs text-[#8696a0]">
            Loading Firebase Accessibility Telemetry...
          </div>
        ) : filteredThreads.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#111b21] border border-[#222d34] text-center space-y-2">
            <Eye className="w-8 h-8 text-emerald-400/50 mx-auto" />
            <p className="text-sm font-semibold text-slate-200">
              No screen activity matching your filters
            </p>
            <p className="text-xs text-[#8696a0] max-w-md mx-auto">
              Chats, watched videos, likes, and app activity from monitored devices appear here
              automatically in clean, merged threads.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Column: Merged Threads Inbox (hidden on mobile when inspecting a thread) */}
            <div
              className={`lg:col-span-4 rounded-2xl bg-[#111b21] border border-[#222d34] overflow-hidden flex-col max-h-[75dvh] lg:max-h-[720px] ${
                mobileShowThread ? "hidden lg:flex" : "flex"
              }`}
            >
              <div className="px-4 py-3 bg-[#202c33]/70 border-b border-[#222d34] flex items-center justify-between">
                <span className="text-xs font-bold text-slate-200">
                  Conversations & Activity ({filteredThreads.length})
                </span>
                <span className="text-[10px] text-emerald-400 font-mono">Merged & Filtered</span>
              </div>

              <div className="divide-y divide-[#222d34]/60 overflow-y-auto flex-1">
                {visibleThreads.map((t) => {
                  const meta = getAppMeta(t.appPackage);
                  const isSelected = activeThread?.threadKey === t.threadKey;
                  return (
                    <button
                      key={t.threadKey}
                      onClick={() => {
                        setSelectedThreadKey(t.threadKey);
                        setMobileShowThread(true);
                      }}
                      className={`w-full text-left p-3.5 transition flex items-start gap-3 active:bg-[#202c33]/70 ${
                        isSelected
                          ? "bg-[#202c33] border-l-2 border-l-emerald-400"
                          : "hover:bg-[#202c33]/40"
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-full ${meta.color} flex items-center justify-center text-white text-xs font-bold flex-shrink-0 shadow`}
                      >
                        {meta.name.slice(0, 2).toUpperCase()}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-white truncate">
                            {t.contactName}
                          </h4>
                          <span className="text-[10px] text-[#8696a0] flex-shrink-0">
                            {formatTimeAgo(t.latestTimestamp)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="text-[10px] font-medium text-emerald-400">
                            {meta.name}
                          </span>
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-[#0c1317] text-cyan-300 border border-[#222d34]">
                            {screenTypeLabel(t.screenType)}
                          </span>
                          {t.phoneNumber && t.phoneNumber !== t.contactName && (
                            <span className="text-[10px] font-mono text-cyan-300">
                              · {t.phoneNumber}
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-300 truncate mt-1">
                          {t.previewLine}
                        </p>

                        <div className="flex items-center gap-2 mt-1.5 text-[10px] text-[#8696a0]">
                          <span className="px-1.5 py-0.5 rounded bg-[#0c1317] border border-[#222d34]">
                            {t.stitchedItems.length} clean items
                          </span>
                          {t.engagement.likes.length > 0 && (
                            <span className="text-rose-400 flex items-center gap-0.5">
                              <Heart className="w-2.5 h-2.5" />
                              {t.engagement.likes[0]}
                            </span>
                          )}
                          {t.engagement.views.length > 0 && (
                            <span className="text-cyan-400 flex items-center gap-0.5">
                              <Play className="w-2.5 h-2.5" />
                              {t.engagement.views[0]}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {filteredThreads.length > threadLimit && (
                <button
                  onClick={() => setThreadLimit((n) => n + 35)}
                  className="p-2.5 text-xs font-semibold text-emerald-400 bg-[#182229] hover:bg-[#202c33] border-t border-[#222d34] transition"
                >
                  Load more threads ({filteredThreads.length - threadLimit} remaining)
                </button>
              )}
            </div>

            {/* Right Column: Clean Structured Reader + Unfiltered/Noise Drawers */}
            <div
              className={`lg:col-span-8 rounded-2xl bg-[#111b21] border border-[#222d34] overflow-hidden flex-col ${
                !mobileShowThread ? "hidden lg:flex" : "flex"
              }`}
            >
              {activeThread && (
                <>
                  {/* Mobile Back Bar */}
                  <div className="lg:hidden px-3 py-2.5 bg-[#182229] border-b border-[#222d34] flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setMobileShowThread(false)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 active:opacity-75"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>All Threads</span>
                    </button>
                    <span className="text-[11px] text-[#8696a0] font-mono">
                      {activeThread.snapshotCount} snapshots
                    </span>
                  </div>

                  {/* Thread Header */}
                  <div className="p-3.5 sm:p-5 bg-[#202c33]/70 border-b border-[#222d34] space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-11 h-11 rounded-full ${
                            getAppMeta(activeThread.appPackage).color
                          } flex items-center justify-center text-white text-sm font-bold flex-shrink-0`}
                        >
                          {getAppMeta(activeThread.appPackage).name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-base font-bold text-white truncate">
                              {activeThread.contactName}
                            </h3>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-semibold">
                              {getAppMeta(activeThread.appPackage).name}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#111b21] border border-[#2a3942] text-slate-300 font-medium">
                              {screenTypeLabel(activeThread.screenType)}
                            </span>
                            {activeThread.phoneNumber && (
                              <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 font-mono">
                                <Phone className="w-3 h-3" />
                                {activeThread.phoneNumber}
                              </span>
                            )}
                            {(activeThread.channelMeta || []).map((cm, i) => (
                              <span
                                key={`cm-${i}`}
                                className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/20"
                              >
                                {cm}
                              </span>
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[#8696a0] mt-0.5">
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3 text-cyan-400" />
                              {formatFullDateTime(activeThread.latestTimestamp)}
                            </span>
                            {activeThread.statusNote && (
                              <span className="text-emerald-400">· {activeThread.statusNote}</span>
                            )}
                            <span>· {activeThread.deviceModel}</span>
                            <span>· {activeThread.snapshotCount} snapshots merged</span>
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={() => handleCopyThread(activeThread)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#111b21] border border-[#2a3942] hover:border-emerald-500/40 text-xs text-slate-200 transition"
                      >
                        {copiedId === activeThread.threadKey ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Export JSON</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* 4-Tab Bar: Horizontally scrollable on mobile */}
                    <div className="flex items-center gap-1.5 pt-1 overflow-x-auto no-scrollbar">
                      <button
                        onClick={() => setInspectorTab("readable")}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                          inspectorTab === "readable"
                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                            : "bg-[#111b21]/70 text-[#8696a0] hover:text-white"
                        }`}
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Readable ({activeThread.stitchedItems.length})</span>
                      </button>

                      <button
                        onClick={() => setInspectorTab("noise")}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                          inspectorTab === "noise"
                            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                            : "bg-[#111b21]/70 text-[#8696a0] hover:text-white"
                        }`}
                      >
                        <Filter className="w-3.5 h-3.5" />
                        <span>UI Noise ({activeThread.noiseItems.length})</span>
                      </button>

                      <button
                        onClick={() => setInspectorTab("controls")}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                          inspectorTab === "controls"
                            ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                            : "bg-[#111b21]/70 text-[#8696a0] hover:text-white"
                        }`}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Buttons ({activeThread.buttons.length})</span>
                      </button>

                      <button
                        onClick={() => setInspectorTab("raw")}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                          inspectorTab === "raw"
                            ? "bg-purple-500/20 text-purple-300 border border-purple-500/40"
                            : "bg-[#111b21]/70 text-[#8696a0] hover:text-white"
                        }`}
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        <span>Snapshots ({activeThread.snapshotCount})</span>
                      </button>
                    </div>
                  </div>

                  {/* Tab Body */}
                  <div className="p-4 sm:p-5 max-h-[600px] overflow-y-auto bg-[#0b141a]">
                    {inspectorTab === "readable" && (
                      <div className="space-y-4">
                        {/* Engagement & Video Summary Strip (Likes, Views, Comments, Duration) */}
                        {(activeThread.engagement.likes.length > 0 ||
                          activeThread.engagement.views.length > 0 ||
                          activeThread.engagement.comments.length > 0 ||
                          activeThread.engagement.durations.length > 0) && (
                          <div className="p-3 rounded-xl bg-[#111b21] border border-[#222d34] flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold text-[#8696a0] mr-1">
                              Activity Highlights:
                            </span>
                            {activeThread.engagement.likes.map((lk, i) => (
                              <span
                                key={`lk-${i}`}
                                className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30"
                              >
                                <Heart className="w-3 h-3" />
                                {lk}
                              </span>
                            ))}
                            {activeThread.engagement.views.map((vw, i) => (
                              <span
                                key={`vw-${i}`}
                                className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                              >
                                <Play className="w-3 h-3" />
                                {vw}
                              </span>
                            ))}
                            {activeThread.engagement.comments.map((cm, i) => (
                              <span
                                key={`cm-${i}`}
                                className="text-xs px-2.5 py-1 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30"
                              >
                                {cm}
                              </span>
                            ))}
                            {activeThread.engagement.durations.map((dr, i) => (
                              <span
                                key={`dr-${i}`}
                                className="text-xs px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono"
                              >
                                Duration: {dr}
                              </span>
                            ))}
                          </div>
                        )}

                        {activeThread.headerLines.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pb-2 border-b border-[#222d34]/70">
                            {activeThread.headerLines.map((hl, idx) => (
                              <span
                                key={idx}
                                className="text-[11px] px-2.5 py-1 rounded-lg bg-[#202c33] text-cyan-200 border border-[#2a3942]"
                              >
                                {hl}
                              </span>
                            ))}
                          </div>
                        )}

                        {activeThread.stitchedItems.length > itemLimit && (
                          <button
                            onClick={() => setItemLimit((n) => n + 80)}
                            className="w-full py-2 text-xs font-semibold text-emerald-400 bg-[#111b21] hover:bg-[#202c33] border border-[#222d34] rounded-xl transition"
                          >
                            Show earlier items ({activeThread.stitchedItems.length - itemLimit} hidden for speed)
                          </button>
                        )}

                        {displayedItems.length === 0 ? (
                          <div className="py-10 text-center text-xs text-[#8696a0]">
                            No high-signal text captured in this thread yet. Check the UI Noise or
                            Unfiltered Snapshots tab to inspect raw entries.
                          </div>
                        ) : activeThread.isChatScreen ? (
                          <div className="space-y-2.5">
                            {displayedItems.map((entry, idx) => {
                              if (entry.kind === "date_divider") {
                                return (
                                  <div key={idx} className="flex justify-center my-2">
                                    <span className="text-[10px] font-semibold px-3 py-0.5 rounded-full bg-[#182229] text-cyan-300 border border-[#2a3942]">
                                      {entry.text}
                                    </span>
                                  </div>
                                );
                              }

                              if (entry.kind === "heading") {
                                return (
                                  <div
                                    key={idx}
                                    className="px-3 py-1.5 rounded-xl bg-[#182229] border-l-2 border-l-emerald-400 text-xs font-bold text-emerald-300"
                                  >
                                    {entry.text}
                                  </div>
                                );
                              }

                              if (entry.kind === "action_cta") {
                                return (
                                  <div key={idx} className="inline-flex mr-1.5">
                                    <span className="text-[11px] px-2.5 py-1 rounded-full bg-[#202c33] text-cyan-300 border border-cyan-500/30 font-medium">
                                      ↗ {entry.text}
                                    </span>
                                  </div>
                                );
                              }

                              const isOutgoing =
                                entry.role === "outgoing" || entry.role === "media_outgoing";
                              const isIncoming =
                                entry.role === "incoming" || entry.role === "media_incoming";

                              if (!isOutgoing && !isIncoming) {
                                return (
                                  <div key={idx} className="p-3 rounded-xl bg-[#111b21] border border-[#222d34] text-slate-200 text-[13px]">
                                    <p className="whitespace-pre-wrap break-words leading-relaxed">
                                      {entry.isMedia ? `📷 ${entry.text}` : entry.text}
                                    </p>
                                    {(entry.time || entry.capturedAt) && (
                                      <span className="text-[10px] text-[#8696a0] font-mono mt-1 inline-block">
                                        {entry.time || formatTimeAgo(entry.capturedAt)}
                                      </span>
                                    )}
                                  </div>
                                );
                              }

                              return (
                                <div
                                  key={idx}
                                  className={`flex flex-col ${
                                    isOutgoing ? "items-end" : "items-start"
                                  }`}
                                >
                                  <span className="text-[10px] text-[#8696a0] mb-0.5 px-1">
                                    {isOutgoing ? "Your Reply (Sent)" : activeThread.contactName}
                                  </span>
                                  <div
                                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${
                                      isOutgoing
                                        ? "bg-[#005c4b] text-slate-100 rounded-tr-sm"
                                        : "bg-[#202c33] text-slate-100 rounded-tl-sm border border-[#2a3942]"
                                    }`}
                                  >
                                    {entry.isMedia ? (
                                      <div className="flex items-center gap-2.5 py-0.5">
                                        <div className="w-8 h-8 rounded-lg bg-black/25 flex items-center justify-center flex-shrink-0">
                                          <ImageIcon className="w-4 h-4 text-cyan-300" />
                                        </div>
                                        <div>
                                          <p className="text-xs font-semibold text-cyan-200">
                                            Shared Photo / Media
                                          </p>
                                          <p className="text-xs text-slate-200">{entry.text}</p>
                                        </div>
                                      </div>
                                    ) : (
                                      <p className="whitespace-pre-wrap break-words leading-relaxed text-[13px]">
                                        {entry.text}
                                      </p>
                                    )}
                                    {(entry.time || entry.capturedAt) && (
                                      <div className="text-[10px] text-slate-300/70 text-right mt-1 font-mono">
                                        {entry.time || formatTimeAgo(entry.capturedAt)}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {displayedItems.map((entry, idx) => {
                              if (entry.kind === "date_divider") {
                                return (
                                  <div key={idx} className="flex justify-center my-2">
                                    <span className="text-[10px] font-semibold px-3 py-0.5 rounded-full bg-[#182229] text-cyan-300 border border-[#2a3942]">
                                      {entry.text}
                                    </span>
                                  </div>
                                );
                              }

                              if (entry.kind === "heading") {
                                return (
                                  <div
                                    key={idx}
                                    className="p-2.5 rounded-xl bg-[#182229] border-l-2 border-l-emerald-400 flex items-center justify-between gap-2"
                                  >
                                    <span className="text-xs font-bold text-emerald-300">
                                      {entry.text}
                                    </span>
                                    <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                                      Heading
                                    </span>
                                  </div>
                                );
                              }

                              if (entry.kind === "inbox_row") {
                                return (
                                  <div
                                    key={idx}
                                    className="p-3 rounded-xl bg-[#111b21] border border-[#222d34] hover:border-[#2a3942] transition flex items-start justify-between gap-3"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-2">
                                        <span className="text-xs font-bold text-white truncate">
                                          {entry.sender}
                                        </span>
                                        {entry.unread && (
                                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">
                                            Unread
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-xs text-slate-300 mt-1 break-words leading-relaxed">
                                        {entry.text}
                                      </p>
                                    </div>
                                    {entry.time && (
                                      <span className="text-[10px] text-cyan-300 font-mono flex-shrink-0">
                                        {entry.time}
                                      </span>
                                    )}
                                  </div>
                                );
                              }

                              if (entry.kind === "action_cta") {
                                return (
                                  <span
                                    key={idx}
                                    className="inline-flex mr-1.5 text-[11px] px-2.5 py-1 rounded-full bg-[#202c33] text-cyan-300 border border-cyan-500/30 font-medium"
                                  >
                                    ↗ {entry.text}
                                  </span>
                                );
                              }

                              return (
                                <div
                                  key={idx}
                                  className="p-3 rounded-xl bg-[#111b21] border border-[#222d34] flex items-start gap-3"
                                >
                                  {entry.isMedia ? (
                                    <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center flex-shrink-0 text-cyan-300">
                                      <ImageIcon className="w-4 h-4" />
                                    </div>
                                  ) : (
                                    <div className="w-6 h-6 rounded-lg bg-[#202c33] flex items-center justify-center flex-shrink-0 text-[#8696a0] mt-0.5">
                                      <Type className="w-3.5 h-3.5" />
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    {entry.isMedia && (
                                      <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300 block mb-0.5">
                                        Image / Video / Media
                                      </span>
                                    )}
                                    <p className="text-[13px] text-slate-100 break-words leading-relaxed">
                                      {entry.text}
                                    </p>
                                    {(entry.time || entry.capturedAt) && (
                                      <span className="text-[10px] text-[#8696a0] font-mono mt-1 inline-block">
                                        {entry.time || formatFullDateTime(entry.capturedAt)}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {activeThread.inputDrafts.length > 0 && (
                          <div className="p-3 rounded-xl bg-[#182229] border border-emerald-500/30 flex items-center gap-2.5">
                            <PenLine className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                            <div className="min-w-0">
                              <span className="text-[10px] uppercase tracking-wider text-emerald-400 font-semibold block">
                                Typing / Search Draft
                              </span>
                              <p className="text-xs text-slate-100 break-words">
                                {activeThread.inputDrafts.join(" · ")}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {inspectorTab === "noise" && (
                      <div className="space-y-3">
                        <p className="text-xs text-[#8696a0]">
                          Navigation tabs, status icons, and repetitive Android UI chrome filtered out
                          of the primary readable view (nothing is deleted):
                        </p>
                        {activeThread.noiseItems.length === 0 ? (
                          <p className="text-xs text-[#8696a0] italic py-6 text-center">
                            No UI chrome noise filtered in this thread.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {activeThread.noiseItems.map((nz, i) => (
                              <span
                                key={i}
                                className="text-xs px-2.5 py-1 rounded-lg bg-[#111b21] border border-[#222d34] text-slate-300"
                                title={nz.viewId || nz.role}
                              >
                                {nz.text}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {inspectorTab === "controls" && (
                      <div>
                        {activeThread.buttons.length === 0 ? (
                          <p className="text-xs text-[#8696a0] italic py-6 text-center">
                            No interactive buttons or toggles captured on the latest frame.
                          </p>
                        ) : (
                          <div className="overflow-x-auto rounded-xl border border-[#222d34]">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-[#202c33] text-[#8696a0] text-[11px]">
                                <tr>
                                  <th className="py-2 px-3">Button / Control</th>
                                  <th className="py-2 px-3">Type</th>
                                  <th className="py-2 px-3">State</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#222d34]/70">
                                {activeThread.buttons.map((btn, i) => (
                                  <tr key={`${btn.id || "btn"}-${i}`} className="bg-[#111b21]">
                                    <td className="py-2 px-3 font-medium text-white">
                                      {btn.label || (
                                        <span className="text-[#8696a0] italic">Icon / Unlabeled</span>
                                      )}
                                      {btn.state && (
                                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                                          {btn.state}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-[11px] text-slate-300">
                                      {btn.class || "Control"}
                                    </td>
                                    <td className="py-2 px-3">
                                      <div className="flex flex-wrap gap-1">
                                        <span
                                          className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded ${
                                            btn.enabled
                                              ? "bg-emerald-500/15 text-emerald-400"
                                              : "bg-rose-500/15 text-rose-400"
                                          }`}
                                        >
                                          {btn.enabled ? (
                                            <CheckCircle2 className="w-2.5 h-2.5" />
                                          ) : (
                                            <XCircle className="w-2.5 h-2.5" />
                                          )}
                                          {btn.enabled ? "Enabled" : "Disabled"}
                                        </span>
                                        {btn.checkable && (
                                          <span
                                            className={`text-[10px] px-1.5 py-0.5 rounded ${
                                              btn.checked
                                                ? "bg-emerald-500/20 text-emerald-300"
                                                : "bg-slate-700/60 text-slate-300"
                                            }`}
                                          >
                                            {btn.checked ? "ON / Checked" : "OFF / Unchecked"}
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}

                    {inspectorTab === "raw" && (
                      <div className="space-y-3 text-xs font-mono">
                        {activeThread.snapshotsDesc.slice(0, 20).map((snap) => (
                          <div
                            key={`${snap.deviceId}:${snap.id}`}
                            className="p-3 rounded-xl bg-[#111b21] border border-[#222d34] space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8696a0]">
                              <span className="text-emerald-400">{snap.eventType}</span>
                              <span>{formatFullDateTime(snap.timestamp)}</span>
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Package: {snap.appPackage} · Nodes: {snap.visitedNodes}
                            </div>
                            <div className="text-[11px] text-slate-200 whitespace-pre-wrap break-words">
                              {snap.texts.join(" | ")}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
