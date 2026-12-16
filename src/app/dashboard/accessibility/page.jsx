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
  Image as ImageIcon,
  MessageSquare,
  Code2,
  PenLine,
} from "lucide-react";

export default function AccessibilityMonitorPage() {
  const { records, deviceStatuses, stats, loading, wsConnected, error } = useAccessibilityData();

  const [search, setSearch] = useState("");
  const [selectedDevice, setSelectedDevice] = useState("all");
  const [selectedApp, setSelectedApp] = useState("all");
  const [viewMode, setViewMode] = useState("organized"); // "organized" | "timeline"
  const [inspectorTab, setInspectorTab] = useState("readable"); // "readable" | "controls" | "raw"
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

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((rec) => {
      if (selectedDevice !== "all" && rec.deviceId !== selectedDevice) return false;
      if (selectedApp !== "all" && rec.appPackage !== selectedApp) return false;
      if (!q) return true;

      const meta = getAppMeta(rec.appPackage);
      const inTexts = rec.texts.some((t) => t.toLowerCase().includes(q));
      const inButtons = rec.buttons.some(
        (b) =>
          (b.label && b.label.toLowerCase().includes(q)) ||
          (b.id && b.id.toLowerCase().includes(q))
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
  }, [records, search, selectedDevice, selectedApp]);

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

      const winKey = rec.windowTitle || "Active Screen";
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
            readable: rec.readable,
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
      subtitle="Human-readable live view of WhatsApp, Instagram, and all active apps — messages, media, and screen controls"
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
                Screen Snapshots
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
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">
                Readable Items
              </p>
              <h3 className="text-sm font-bold text-white font-mono">
                {stats.totalTexts} lines · {stats.totalButtons} btns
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

        {/* Search & Filter Controls */}
        <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#8696a0]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search contact, app, message text, or media..."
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
              <span>By App & Screen</span>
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
              <span>Recent Feed ({filteredRecords.length})</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Main Workspace */}
        {loading && records.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#111b21] border border-[#222d34] text-center text-xs text-[#8696a0]">
            Loading Firebase Accessibility Telemetry...
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#111b21] border border-[#222d34] text-center space-y-2">
            <Eye className="w-8 h-8 text-emerald-400/50 mx-auto" />
            <p className="text-sm font-semibold text-slate-200">
              No screen captures found yet
            </p>
            <p className="text-xs text-[#8696a0] max-w-md mx-auto">
              Once Screen Accessibility Service is enabled on the target device, readable chats,
              media descriptions, and app screens will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Directory */}
            <div className="lg:col-span-5 space-y-3 max-h-[700px] overflow-y-auto pr-1">
              {viewMode === "organized" ? (
                organizedApps.map((app) => (
                  <div
                    key={app.appPackage}
                    className="rounded-2xl bg-[#111b21] border border-[#222d34] overflow-hidden"
                  >
                    <div className="px-4 py-3 bg-[#202c33]/70 border-b border-[#222d34] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-xl ${app.meta.color} flex items-center justify-center text-white text-xs font-bold flex-shrink-0`}
                        >
                          {app.meta.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-xs font-bold text-white truncate">{app.meta.name}</h4>
                          <p className="text-[10px] text-[#8696a0] truncate">
                            Last active {formatTimeAgo(app.latestTimestamp)}
                          </p>
                        </div>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 font-semibold flex-shrink-0">
                        {app.windowGroups.length} {app.windowGroups.length === 1 ? "screen" : "screens"}
                      </span>
                    </div>

                    <div className="divide-y divide-[#222d34]/60">
                      {app.windowGroups.map((win) => (
                        <div key={win.windowTitle} className="p-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-cyan-300 truncate">
                              {win.windowTitle}
                            </span>
                            <span className="text-[10px] text-[#8696a0] flex-shrink-0">
                              {win.events.length} updates
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {win.events.slice(0, 5).map((ev) => {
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
                                      : "bg-[#0c1317]/70 border-[#222d34] hover:border-[#374248]"
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs text-slate-200 truncate font-medium">
                                      {ev.readable.previewLine}
                                    </p>
                                    <p className="text-[10px] text-[#8696a0] mt-0.5">
                                      {formatTimeAgo(ev.timestamp)} · {ev.readable.readableEntries.length} items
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
                            {meta.name} · <span className="text-cyan-300">{ev.windowTitle}</span>
                          </span>
                          <span className="text-[10px] text-[#8696a0] flex-shrink-0">
                            {formatTimeAgo(ev.timestamp)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-200 truncate">
                          {ev.readable.previewLine}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Panel: Human-Readable Screen Mirror */}
            <div className="lg:col-span-7 rounded-2xl bg-[#111b21] border border-[#222d34] overflow-hidden">
              {activeRecord && (
                <>
                  {/* Screen Header */}
                  <div className="p-4 sm:p-5 bg-[#202c33]/70 border-b border-[#222d34] space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl ${
                            getAppMeta(activeRecord.appPackage).color
                          } flex items-center justify-center text-white text-sm font-bold flex-shrink-0`}
                        >
                          {getAppMeta(activeRecord.appPackage).name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-base font-bold text-white truncate">
                              {activeRecord.windowTitle}
                            </h3>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-semibold">
                              {getAppMeta(activeRecord.appPackage).name}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[#8696a0] mt-0.5">
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3 text-cyan-400" />
                              {formatFullDateTime(activeRecord.timestamp)}
                            </span>
                            <span>·</span>
                            <span>{activeRecord.deviceModel}</span>
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={() => handleCopyJson(activeRecord)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#111b21] border border-[#2a3942] hover:border-emerald-500/40 text-xs text-slate-200 transition"
                      >
                        {copiedId === activeRecord.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Inspector Tabs */}
                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        onClick={() => setInspectorTab("readable")}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                          inspectorTab === "readable"
                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                            : "bg-[#111b21]/60 text-[#8696a0] hover:text-white"
                        }`}
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Readable View</span>
                      </button>
                      <button
                        onClick={() => setInspectorTab("controls")}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                          inspectorTab === "controls"
                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                            : "bg-[#111b21]/60 text-[#8696a0] hover:text-white"
                        }`}
                      >
                        <MousePointerClick className="w-3.5 h-3.5" />
                        <span>Buttons & Controls ({activeRecord.buttons.length})</span>
                      </button>
                      <button
                        onClick={() => setInspectorTab("raw")}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                          inspectorTab === "raw"
                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                            : "bg-[#111b21]/60 text-[#8696a0] hover:text-white"
                        }`}
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        <span>Technical Info</span>
                      </button>
                    </div>
                  </div>

                  {/* Tab Body */}
                  <div className="p-4 sm:p-5 max-h-[580px] overflow-y-auto bg-[#0b141a]">
                    {inspectorTab === "readable" && (
                      <div className="space-y-4">
                        {/* Subheader lines (e.g. "online", "last seen", URL bar) */}
                        {activeRecord.readable.headerLines.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pb-2 border-b border-[#222d34]/70">
                            {activeRecord.readable.headerLines.map((hl, idx) => (
                              <span
                                key={idx}
                                className="text-[11px] px-2.5 py-1 rounded-lg bg-[#202c33] text-cyan-200 border border-[#2a3942]"
                              >
                                {hl}
                              </span>
                            ))}
                          </div>
                        )}

                        {activeRecord.readable.readableEntries.length === 0 ? (
                          <div className="py-10 text-center text-xs text-[#8696a0]">
                            No readable messages or screen text on this frame.
                          </div>
                        ) : activeRecord.readable.isChatScreen ? (
                          /* WhatsApp / Instagram DM Conversation Bubble Mirror */
                          <div className="space-y-2.5">
                            {activeRecord.readable.readableEntries.map((entry, idx) => {
                              const isOutgoing =
                                entry.role === "outgoing" || entry.role === "media_outgoing";
                              const isIncoming =
                                entry.role === "incoming" || entry.role === "media_incoming";

                              if (!isOutgoing && !isIncoming) {
                                return (
                                  <div key={idx} className="flex justify-center my-1.5">
                                    <span className="text-[11px] px-3 py-1 rounded-full bg-[#182229] text-[#8696a0] border border-[#222d34]">
                                      {entry.isMedia ? `📷 ${entry.text}` : entry.text}
                                    </span>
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
                                    {isOutgoing ? "Sent (This Device)" : activeRecord.windowTitle}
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
                                            Shared Image / Media
                                          </p>
                                          <p className="text-xs text-slate-200">{entry.text}</p>
                                        </div>
                                      </div>
                                    ) : (
                                      <p className="whitespace-pre-wrap break-words leading-relaxed text-[13px]">
                                        {entry.text}
                                      </p>
                                    )}
                                    {entry.time && (
                                      <div className="text-[10px] text-slate-300/70 text-right mt-1 font-mono">
                                        {entry.time}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          /* Clean Reading Order View for Instagram Feed, Chrome, YouTube, Settings, etc. */
                          <div className="space-y-2.5">
                            {activeRecord.readable.readableEntries.map((entry, idx) => (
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
                                      Image / Media on Screen
                                    </span>
                                  )}
                                  <p className="text-[13px] text-slate-100 break-words leading-relaxed">
                                    {entry.text}
                                  </p>
                                  {entry.time && (
                                    <span className="text-[10px] text-[#8696a0] font-mono mt-1 inline-block">
                                      {entry.time}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Typed / Active Input Box Draft */}
                        {activeRecord.readable.inputDrafts.length > 0 && (
                          <div className="p-3 rounded-xl bg-[#182229] border border-emerald-500/30 flex items-center gap-2.5">
                            <PenLine className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                            <div className="min-w-0">
                              <span className="text-[10px] uppercase tracking-wider text-emerald-400 font-semibold block">
                                Typing / Search Field
                              </span>
                              <p className="text-xs text-slate-100 break-words">
                                {activeRecord.readable.inputDrafts.join(" · ")}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {inspectorTab === "controls" && (
                      <div>
                        {activeRecord.buttons.length === 0 ? (
                          <p className="text-xs text-[#8696a0] italic py-6 text-center">
                            No interactive buttons or toggles captured on this screen.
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
                                {activeRecord.buttons.map((btn, i) => (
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
                                        {btn.selected && (
                                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300">
                                            Selected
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
                        <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-[#111b21] border border-[#222d34] text-[#8696a0]">
                          <div>Package: <span className="text-slate-200">{activeRecord.appPackage}</span></div>
                          <div>Event: <span className="text-emerald-400">{activeRecord.eventType}</span></div>
                          <div>Device ID: <span className="text-slate-200">{activeRecord.deviceId}</span></div>
                          <div>Nodes Scanned: <span className="text-slate-200">{activeRecord.visitedNodes}</span></div>
                        </div>
                        <pre className="p-3 rounded-xl bg-[#111b21] border border-[#222d34] text-[11px] text-slate-300 overflow-x-auto whitespace-pre-wrap">
                          {JSON.stringify(
                            {
                              windowTitle: activeRecord.windowTitle,
                              texts: activeRecord.texts,
                              items: activeRecord.items,
                              buttons: activeRecord.buttons,
                            },
                            null,
                            2
                          )}
                        </pre>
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
