"use client";

import React, { useState, useMemo, useEffect } from "react";
import dynamic from "next/dynamic";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useLocationData } from "@/hooks/useLocationData";
import { formatFullDateTime, formatTimeAgo } from "@/lib/utils/formatters";
import {
  MapPin,
  Navigation,
  Radio,
  History,
  ExternalLink,
  RefreshCw,
  Smartphone,
  Clock,
  Layers,
  Crosshair,
  Wifi,
  WifiOff,
} from "lucide-react";

const LiveMap = dynamic(() => import("@/components/location/LiveMap"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[460px] sm:h-[520px] rounded-2xl bg-[#111b21] border border-[#222d34] flex items-center justify-center text-sm text-[#8696a0]">
      Initializing interactive map canvas...
    </div>
  ),
});

export default function LiveLocationPage() {
  const { devices, loading, wsConnected, error, pingDeviceLocation } = useLocationData();
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [mapStyle, setMapStyle] = useState("street"); // 'street' | 'dark' | 'satellite'
  const [followLive, setFollowLive] = useState(true);
  const [showHistoryPath, setShowHistoryPath] = useState(true);
  const [focusedPoint, setFocusedPoint] = useState(null);
  const [pinging, setPinging] = useState(false);

  // Auto-select first active device once loaded
  useEffect(() => {
    if (!selectedDeviceId && devices.length > 0) {
      setSelectedDeviceId(devices[0].deviceId);
    }
  }, [devices, selectedDeviceId]);

  const selectedDevice = useMemo(() => {
    if (!devices.length) return null;
    return devices.find((d) => d.deviceId === selectedDeviceId) || devices[0];
  }, [devices, selectedDeviceId]);

  const handlePingNow = async () => {
    if (!selectedDevice) return;
    setPinging(true);
    setFocusedPoint(null);
    setFollowLive(true);
    await pingDeviceLocation(selectedDevice.deviceId);
    setTimeout(() => setPinging(false), 1800);
  };

  const currentLoc = selectedDevice?.current || null;
  const historyList = selectedDevice?.history || [];

  return (
    <DashboardLayout
      title="Live GPS Location Tracker"
      subtitle="Real-time Firebase WebSocket coordinates, 5-minute background telemetry, and route history"
    >
      <div className="p-4 sm:p-6 space-y-5">
        {/* Top Metrics Row */}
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
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">Firebase WebSocket</p>
              <h3 className={`text-sm font-bold ${wsConnected ? "text-emerald-400" : "text-amber-400"}`}>
                {wsConnected ? "Live Connected" : "Connecting..."}
              </h3>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
              <MapPin className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">Current Position</p>
              <h3 className="text-xs sm:text-sm font-bold text-white font-mono truncate">
                {currentLoc
                  ? `${currentLoc.latitude.toFixed(5)}, ${currentLoc.longitude.toFixed(5)}`
                  : "Waiting for GPS"}
              </h3>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">Last Update</p>
              <h3 className="text-sm font-bold text-white">
                {currentLoc ? formatTimeAgo(currentLoc.timestamp) : "No signal"}
              </h3>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
              <History className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#8696a0] uppercase tracking-wider">Trail Points</p>
              <h3 className="text-xl font-bold text-white font-mono">{historyList.length}</h3>
            </div>
          </div>
        </div>

        {/* Map Controls Toolbar */}
        <div className="p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Device Selector */}
            <div className="flex items-center gap-2 bg-[#202c33] border border-[#2a3942] rounded-xl px-3 py-1.5">
              <Smartphone className="w-4 h-4 text-emerald-400" />
              <select
                value={selectedDevice?.deviceId || ""}
                onChange={(e) => {
                  setSelectedDeviceId(e.target.value);
                  setFocusedPoint(null);
                  setFollowLive(true);
                }}
                className="bg-transparent text-xs font-medium text-white focus:outline-none"
              >
                {devices.length === 0 ? (
                  <option value="" className="bg-[#111b21]">
                    No active location devices yet
                  </option>
                ) : (
                  devices.map((dev) => (
                    <option key={dev.deviceId} value={dev.deviceId} className="bg-[#111b21]">
                      {dev.deviceModel} ({dev.deviceId.slice(0, 8)}...)
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Map Layers */}
            <div className="flex items-center gap-1 bg-[#202c33] border border-[#2a3942] rounded-xl p-1">
              {[
                { id: "street", label: "Street" },
                { id: "dark", label: "Dark" },
                { id: "satellite", label: "Satellite" },
              ].map((layer) => (
                <button
                  key={layer.id}
                  onClick={() => setMapStyle(layer.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-lg transition ${
                    mapStyle === layer.id
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                      : "text-[#8696a0] hover:text-white"
                  }`}
                >
                  {layer.label}
                </button>
              ))}
            </div>

            {/* History Path Toggle */}
            <button
              onClick={() => setShowHistoryPath((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-xl border flex items-center gap-1.5 transition ${
                showHistoryPath
                  ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                  : "bg-[#202c33] border-[#2a3942] text-[#8696a0]"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Past Trail
            </button>

            {/* Auto-Follow Toggle */}
            <button
              onClick={() => {
                setFocusedPoint(null);
                setFollowLive((v) => !v);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-xl border flex items-center gap-1.5 transition ${
                followLive
                  ? "bg-blue-500/15 border-blue-500/30 text-blue-300"
                  : "bg-[#202c33] border-[#2a3942] text-[#8696a0]"
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              Follow Live
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handlePingNow}
              disabled={!selectedDevice || pinging}
              className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-50 border border-emerald-500/40 text-emerald-300 flex items-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pinging ? "animate-spin" : ""}`} />
              {pinging ? "Pinging Device..." : "Fetch Live Now"}
            </button>

            {currentLoc && (
              <a
                href={`https://www.google.com/maps?q=${currentLoc.latitude},${currentLoc.longitude}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#202c33] hover:bg-[#2a3942] border border-[#2a3942] text-slate-200 flex items-center gap-1.5 transition"
              >
                <Navigation className="w-3.5 h-3.5 text-blue-400" />
                Open Google Maps
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            Location stream notice: {error}
          </div>
        )}

        {/* Real-Time Interactive Map */}
        <div className="relative">
          <LiveMap
            selectedDevice={selectedDevice}
            focusedPoint={focusedPoint}
            mapStyle={mapStyle}
            followLive={followLive}
            showHistoryPath={showHistoryPath}
          />

          {!loading && !currentLoc && (
            <div className="mt-3 p-4 rounded-xl bg-[#111b21] border border-[#222d34] text-xs text-[#8696a0] flex items-center gap-2">
              <Radio className="w-4 h-4 text-emerald-400 animate-pulse shrink-0" />
              <span>
                Listening on Firebase RTDB WebSocket (<code className="text-emerald-400">/device_locations</code>). Grant location permission in the Android app to start receiving 5-minute &amp; live updates here.
              </span>
            </div>
          )}
        </div>

        {/* Past Location History Timeline */}
        <div className="overflow-hidden rounded-2xl bg-[#111b21] border border-[#222d34] shadow-sm">
          <div className="p-4 bg-[#202c33] border-b border-[#222d34] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-400" />
              <span>Location Movement History</span>
            </h3>
            <span className="text-[11px] text-[#8696a0]">
              Plaintext RTDB Sync • Every 5 Minutes
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#111b21] text-[#8696a0] font-semibold border-b border-[#222d34]">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Coordinates (Lat, Lng)</th>
                  <th className="py-3 px-4">Provider</th>
                  <th className="py-3 px-4">Accuracy</th>
                  <th className="py-3 px-4">Speed</th>
                  <th className="py-3 px-4 text-right">Map Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222d34]/60 text-slate-200">
                {historyList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#8696a0]">
                      No location coordinates recorded yet.
                    </td>
                  </tr>
                ) : (
                  historyList.map((pt, idx) => {
                    const isCurrent = idx === 0;
                    const isFocused = focusedPoint && focusedPoint.timestamp === pt.timestamp;
                    return (
                      <tr
                        key={pt.id}
                        className={`transition ${
                          isFocused
                            ? "bg-amber-500/10"
                            : isCurrent
                            ? "bg-emerald-500/5 hover:bg-emerald-500/10"
                            : "hover:bg-[#202c33]/50"
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            {isCurrent && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                LIVE
                              </span>
                            )}
                            <div>
                              <div className="font-medium text-white">
                                {formatFullDateTime(pt.timestamp)}
                              </div>
                              <div className="text-[11px] text-[#8696a0]">
                                {formatTimeAgo(pt.timestamp)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-emerald-300">
                          {pt.latitude.toFixed(6)}, {pt.longitude.toFixed(6)}
                        </td>
                        <td className="py-3 px-4 uppercase text-[11px] text-slate-300">
                          {pt.provider}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300">
                          ±{Math.round(pt.accuracy)} m
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300">
                          {pt.speed > 0 ? `${(pt.speed * 3.6).toFixed(1)} km/h` : "0 km/h"}
                        </td>
                        <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                          <button
                            onClick={() => {
                              setFollowLive(false);
                              setFocusedPoint(pt);
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium rounded-lg bg-[#202c33] hover:bg-[#2a3942] border border-[#2a3942] text-white transition"
                          >
                            Focus on Map
                          </button>
                          <a
                            href={`https://www.google.com/maps?q=${pt.latitude},${pt.longitude}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 transition"
                          >
                            Google Maps
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
