"use client";

import React, { useState, useMemo, useEffect } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAccessibilityData } from "@/hooks/useAccessibilityData";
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
  LayoutGrid,
  List,
  ChevronRight,
  Copy,
  Check,
  ShieldAlert,
} from "lucide-react";

export default function AccessibilityMonitorPage() {
  const { records, deviceStatuses, stats, loading, wsConnected, error } = useAccessibilityData();

  const [search, setSearch] = useState("");
  const [selectedDevice, setSelectedDevice] = useState("all");
  const [selectedApp, setSelectedApp] = useState("all");
  const [selectedEventType, setSelectedEventType] = useState("all");
  const [viewMode, setViewMode] = useState("organized"); // "organized" | "timeline"
  const [selectedRecordId, setSelectedRecordId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const deviceOptions = useMemo(() => {
    const ids = new Set([
      ...records.map((r) => r.deviceId),
      ...deviceStatuses.map((s) => s.deviceId),
    ]);
    return Array.from(ids);
  }, [records, deviceStatuses]);

  const appOptions = useMemo(() => {
    return Array.from(new Set(records.map((r) => r.appPackage))).sort();
  }, [records]);

  const eventTypeOptions = useMemo(() => {
    return Array.from(new Set(records.map((r) => r.eventType))).sort();
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((rec) => {
      if (selectedDevice !== "all" && rec.deviceId !== selectedDevice) return false;
      if (selectedApp !== "all" && rec.appPackage !== selectedApp) return false;
      if (selectedEventType !== "all" && rec.eventType !== selectedEventType) return false;
      if (!q) return true;

      const meta = getAppMeta(rec.appPackage);
      const inTexts = rec.texts.some((t) => t.toLowerCase().includes(q));
      const inButtons = rec.buttons.some(
        (b) =>
          (b.label && b.label.toLowerCase().includes(q)) ||
          (b.id && b.id.toLowerCase().includes(q)) ||
          (b.class && b.class.toLowerCase().includes(q))
      );

      return (
        rec.appPackage.toLowerCase().includes(q) ||
        meta.name.toLowerCase().includes(q) ||
        rec.windowTitle.toLowerCase().includes(q) ||
        rec.deviceId.toLowerCase().includes(q) ||
        inTexts ||
        inButtons
      );
    });
  }, [records, search, selectedDevice, selectedApp, selectedEventType]);

  // Organized by App Package -> Window Title -> Events
  const organizedApps = useMemo(() => {
    const appMap = new Map();
    for (const rec of filteredRecords) {
      let appBucket = appMap.get(rec.appPackage);
      if (!appBucket) {
        appBucket = {
          appPackage: rec.appPackage,
          meta: getAppMeta(rec.appPackage),
          totalEvents: 0,
          latestTimestamp: rec.timestamp,
          windows: new Map(),
        };
        appMap.set(rec.appPackage, appBucket);
      }
      appBucket.totalEvents += 1;
      if (rec.timestamp > appBucket.latestTimestamp) {
        appBucket.latestTimestamp = rec.timestamp;
      }

      const winKey = rec.windowTitle || "(Untitled Screen)";
      let winList = appBucket.windows.get(winKey);
      if (!winList) {
        winList = [];
        appBucket.windows.set(winKey, winList);
      }
      winList.push(rec);
    }

    return Array.from(appMap.values())
      .map((app) => ({
        ...app,
        windowGroups: Array.from(app.windows.entries()).map(([windowTitle, events]) => ({
          windowTitle,
          events,
          latestEvent: events[0],
        })),
      }))
      .sort((a, b) => b.latestTimestamp - a.latestTimestamp);
  }, [filteredRecords]);

  useEffect(() => {
    if (filteredRecords.length === 0) {
      setSelectedRecordId(null);
      return;
    }
    const exists = filteredRecords.some((r) => `${r.deviceId}:${r.id}` === selectedRecordId);
    if (!exists) {
      setSelectedRecordId(`${filteredRecords[0].deviceId}:${filteredRecords[0].id}`);
    }
  }, [filteredRecords, selectedRecordId]);

  const activeRecord = useMemo(() => {
    if (!filteredRecords.length) return null;
    return (
      filteredRecords.find((r) => `${r.deviceId}:${r.id}` === selectedRecordId) ||
      filteredRecords[0]
    );
  }, [filteredRecords, selectedRecordId]);

  const handleCopyJson = async (rec) => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(
          {
            deviceId: rec.deviceId,
            appPackage: rec.appPackage,
            windowTitle: rec.windowTitle,
            eventType: rec.eventType,
            timestamp: rec.timestamp,
            texts: rec.texts,
            buttons: rec.buttons,
          },
          null,
          2
        )
      );
      setCopiedId(rec.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <DashboardLayout
      title="Screen Accessibility Monitor"
      subtitle="Organized live UI hierarchy captures: active window titles, screen text content, and interactive button states"
    >
      <div className="p-4 sm:p-6 space-y-5">
        {/* Top Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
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
              <Eye className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
                Screen Captures
              </p>
              <h3 className="text-xl font-bold text-white font-mono">{stats.totalEvents}</h3>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
                Apps Monitored
              </p>
              <h3 className="text-xl font-bold text-white font-mono">{stats.uniqueApps}</h3>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
              <MousePointerClick className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
                Controls & Texts
              </p>
              <h3 className="text-sm font-bold text-white font-mono">
                {stats.totalButtons} btns · {stats.totalTexts} txt
              </h3>
            </div>
          </div>
        </div>

        {/* Live Device Accessibility Status Bar */}
        {deviceStatuses.length > 0 && (
          <div className="p-3.5 rounded-2xl bg-[#111b21] border border-[#222d34]">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8696a0] mb-2.5 flex items-center gap-2">
              <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
              <span>Device Accessibility Service Lifecycle Status</span>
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
                      <span className="text-[10px] font-mono text-[#8696a0]">
                        ({st.deviceId.slice(0, 8)})
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8696a0] truncate mt-0.5 font-mono">
                      {st.activePackage
                        ? `Active: ${st.activePackage}`
                        : st.reason || "Idle / Background"}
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
                      {st.loggingActive ? "MONITORING" : "STOPPED"}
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

        {/* Search, Filter & Organization Controls */}
        <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#8696a0]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search app, window title, captured text, or button..."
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
                  {getAppMeta(pkg).name} ({pkg})
                </option>
              ))}
            </select>

            <select
              value={selectedEventType}
              onChange={(e) => setSelectedEventType(e.target.value)}
              className="px-3 py-1.5 text-xs bg-[#202c33] border border-[#2a3942] rounded-xl text-slate-200 focus:outline-none"
            >
              <option value="all">All Events</option>
              {eventTypeOptions.map((ev) => (
                <option key={ev} value={ev}>
                  {ev}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 bg-[#202c33] border border-[#2a3942] rounded-xl p-1 self-start xl:self-auto">
            <button
              onClick={() => setViewMode("organized")}
              className={`flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-lg transition ${
                viewMode === "organized"
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "text-[#8696a0] hover:text-white"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Organized by App</span>
            </button>
            <button
              onClick={() => setViewMode("timeline")}
              className={`flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-lg transition ${
                viewMode === "timeline"
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "text-[#8696a0] hover:text-white"
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Timeline ({filteredRecords.length})</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Main Split Workspace: Organized App/Window Explorer + Inspector */}
        {loading && records.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#111b21] border border-[#222d34] text-center text-xs text-[#8696a0]">
            Loading Firebase Accessibility Telemetry...
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#111b21] border border-[#222d34] text-center space-y-2">
            <Eye className="w-8 h-8 text-emerald-400/50 mx-auto" />
            <p className="text-sm font-semibold text-slate-200">
              No screen accessibility captures found yet
            </p>
            <p className="text-xs text-[#8696a0] max-w-md mx-auto">
              Once a device enables Screen Accessibility Service, active window titles, visible text,
              and button states will stream here in real time.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Column: Organized Apps & Windows OR Timeline */}
            <div className="lg:col-span-5 space-y-3 max-h-[680px] overflow-y-auto pr-1">
              {viewMode === "organized" ? (
                organizedApps.map((app) => (
                  <div
                    key={app.appPackage}
                    className="rounded-2xl bg-[#111b21] border border-[#222d34] overflow-hidden"
                  >
                    {/* App Header */}
                    <div className="px-4 py-3 bg-[#202c33]/70 border-b border-[#222d34] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-xl ${app.meta.color} flex items-center justify-center text-white text-xs font-bold flex-shrink-0`}
                        >
                          {app.meta.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-xs font-bold text-white truncate">{app.meta.name}</h4>
                          <p className="text-[10px] font-mono text-[#8696a0] truncate">
                            {app.appPackage}
                          </p>
                        </div>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 font-mono font-semibold flex-shrink-0">
                        {app.totalEvents} screens
                      </span>
                    </div>

                    {/* Window Titles under this App */}
                    <div className="divide-y divide-[#222d34]/60">
                      {app.windowGroups.map((win) => (
                        <div key={win.windowTitle} className="p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-cyan-300 truncate">
                              {win.windowTitle}
                            </span>
                            <span className="text-[10px] text-[#8696a0] font-mono flex-shrink-0">
                              {win.events.length}x
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {win.events.slice(0, 6).map((ev) => {
                              const recKey = `${ev.deviceId}:${ev.id}`;
                              const isSelected =
                                activeRecord && `${activeRecord.deviceId}:${activeRecord.id}` === recKey;
                              return (
                                <button
                                  key={recKey}
                                  onClick={() => setSelectedRecordId(recKey)}
                                  className={`w-full text-left p-2.5 rounded-xl border transition flex items-center justify-between gap-2 ${
                                    isSelected
                                      ? "bg-emerald-500/10 border-emerald-500/40"
                                      : "bg-[#0c1317]/60 border-[#222d34] hover:border-[#374248]"
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 text-[10px] font-mono text-[#8696a0]">
                                      <span className="text-emerald-400">{ev.eventType}</span>
                                      <span>·</span>
                                      <span>{formatTimeAgo(ev.timestamp)}</span>
                                    </div>
                                    <p className="text-[11px] text-slate-300 truncate mt-0.5">
                                      {ev.texts.slice(0, 3).join(" | ") || `${ev.visitedNodes} nodes`}
                                    </p>
                                  </div>
                                  <ChevronRight className="w-3.5 h-3.5 text-[#8696a0] flex-shrink-0" />
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              ) : (
                <div className="space-y-2">
                  {filteredRecords.map((ev) => {
                    const meta = getAppMeta(ev.appPackage);
                    const recKey = `${ev.deviceId}:${ev.id}`;
                    const isSelected =
                      activeRecord && `${activeRecord.deviceId}:${activeRecord.id}` === recKey;
                    return (
                      <button
                        key={recKey}
                        onClick={() => setSelectedRecordId(recKey)}
                        className={`w-full text-left p-3.5 rounded-2xl border transition ${
                          isSelected
                            ? "bg-emerald-500/10 border-emerald-500/40"
                            : "bg-[#111b21] border-[#222d34] hover:border-[#374248]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-xs font-bold text-white truncate">
                            {meta.name} — <span className="text-cyan-300">{ev.windowTitle}</span>
                          </span>
                          <span className="text-[10px] font-mono text-[#8696a0] flex-shrink-0">
                            {formatTimeAgo(ev.timestamp)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] font-mono text-[#8696a0] mb-1">
                          <span className="text-emerald-400">{ev.eventType}</span>
                          <span>·</span>
                          <span>{ev.texts.length} texts</span>
                          <span>·</span>
                          <span>{ev.buttons.length} buttons</span>
                        </div>
                        <p className="text-[11px] text-slate-300 truncate">
                          {ev.texts.slice(0, 4).join(" · ") || ev.appPackage}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Column: Detailed Hierarchy Inspector */}
            <div className="lg:col-span-7 rounded-2xl bg-[#111b21] border border-[#222d34] overflow-hidden">
              {activeRecord && (
                <>
                  <div className="p-4 sm:p-5 bg-[#202c33]/60 border-b border-[#222d34] flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 font-semibold">
                          {getAppMeta(activeRecord.appPackage).name}
                        </span>
                        <span className="text-[11px] font-mono text-[#8696a0]">
                          {activeRecord.appPackage}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-white mt-1.5">
                        {activeRecord.windowTitle}
                      </h3>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#8696a0] font-mono mt-1">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-cyan-400" />
                          {formatFullDateTime(activeRecord.timestamp)}
                        </span>
                        <span>Event: {activeRecord.eventType}</span>
                        <span>Nodes: {activeRecord.visitedNodes}</span>
                        <span>Device: {activeRecord.deviceId.slice(0, 10)}</span>
                      </div>
                    </div>

                    <button
                      onClick={() => handleCopyJson(activeRecord)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#202c33] border border-[#2a3942] hover:border-emerald-500/40 text-xs text-slate-200 transition"
                    >
                      {copiedId === activeRecord.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy JSON</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="p-4 sm:p-5 space-y-5 max-h-[560px] overflow-y-auto">
                    {/* Captured Text Content */}
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#8696a0] mb-2.5 flex items-center gap-2">
                        <Type className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Captured Screen Text ({activeRecord.texts.length})</span>
                      </h4>
                      {activeRecord.texts.length === 0 ? (
                        <p className="text-xs text-[#8696a0] italic">No visible text captured on this frame.</p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {activeRecord.texts.map((txt, idx) => (
                            <div
                              key={`${idx}-${txt.slice(0, 16)}`}
                              className="p-2.5 rounded-xl bg-[#0c1317] border border-[#222d34] text-xs text-slate-200 break-words"
                            >
                              {txt}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Interactive Button & Control States */}
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#8696a0] mb-2.5 flex items-center gap-2">
                        <MousePointerClick className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Button & Control States ({activeRecord.buttons.length})</span>
                      </h4>
                      {activeRecord.buttons.length === 0 ? (
                        <p className="text-xs text-[#8696a0] italic">
                          No interactive buttons or toggles captured on this frame.
                        </p>
                      ) : (
                        <div className="overflow-x-auto rounded-xl border border-[#222d34]">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-[#202c33] text-[#8696a0] text-[11px]">
                              <tr>
                                <th className="py-2 px-3">Label</th>
                                <th className="py-2 px-3">Control</th>
                                <th className="py-2 px-3">States</th>
                                <th className="py-2 px-3">View ID</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#222d34]/70">
                              {activeRecord.buttons.map((btn, i) => (
                                <tr key={`${btn.id || "btn"}-${i}`} className="bg-[#0c1317]/60">
                                  <td className="py-2 px-3 font-medium text-white">
                                    {btn.label || <span className="text-[#8696a0] italic">(no label)</span>}
                                    {btn.state && (
                                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                                        {btn.state}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 font-mono text-[11px] text-slate-300">
                                    {btn.class || "View"}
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
                                        {btn.enabled ? "enabled" : "disabled"}
                                      </span>
                                      {btn.clickable && (
                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300">
                                          clickable
                                        </span>
                                      )}
                                      {btn.checkable && (
                                        <span
                                          className={`text-[10px] px-1.5 py-0.5 rounded ${
                                            btn.checked
                                              ? "bg-emerald-500/20 text-emerald-300"
                                              : "bg-slate-700/60 text-slate-300"
                                          }`}
                                        >
                                          {btn.checked ? "checked" : "unchecked"}
                                        </span>
                                      )}
                                      {btn.selected && (
                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300">
                                          selected
                                        </span>
                                      )}
                                      {btn.focused && (
                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                                          focused
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 font-mono text-[10px] text-[#8696a0] max-w-[180px] truncate">
                                    {btn.id || "—"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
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
