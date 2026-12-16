"use client";

import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { formatFullDateTime } from "@/lib/utils/formatters";

const TILE_LAYERS = {
  street: {
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19,
  },
  dark: {
    url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    attribution: "&copy; OpenStreetMap &copy; CARTO",
    maxZoom: 19,
  },
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri",
    maxZoom: 19,
  },
};

export default function LiveMap({
  selectedDevice,
  focusedPoint,
  mapStyle = "street",
  followLive = true,
  showHistoryPath = true,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const overlaysRef = useRef(null);
  const hasAutoCenteredRef = useRef(false);

  // 1. Initialize Leaflet Map instance once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter = selectedDevice?.current
      ? [selectedDevice.current.latitude, selectedDevice.current.longitude]
      : [24.8607, 67.0011];

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: selectedDevice?.current ? 15 : 5,
      zoomControl: true,
    });

    const layerCfg = TILE_LAYERS[mapStyle] || TILE_LAYERS.street;
    tileLayerRef.current = L.tileLayer(layerCfg.url, {
      attribution: layerCfg.attribution,
      maxZoom: layerCfg.maxZoom,
    }).addTo(map);

    overlaysRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      overlaysRef.current = null;
    };
  }, []);

  // 2. Switch base map style (Street / Dark / Satellite)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const layerCfg = TILE_LAYERS[mapStyle] || TILE_LAYERS.street;
    tileLayerRef.current = L.tileLayer(layerCfg.url, {
      attribution: layerCfg.attribution,
      maxZoom: layerCfg.maxZoom,
    }).addTo(map);
  }, [mapStyle]);

  // 3. Render live device marker, accuracy circle, and movement history polyline
  useEffect(() => {
    const map = mapRef.current;
    const group = overlaysRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (!selectedDevice || !selectedDevice.current) return;

    const { current, history = [] } = selectedDevice;

    // Draw movement polyline + past breadcrumbs (oldest -> newest)
    if (showHistoryPath && history.length > 0) {
      const chronological = [...history].reverse();
      const latLngs = chronological.map((pt) => [pt.latitude, pt.longitude]);

      if (latLngs.length > 1) {
        L.polyline(latLngs, {
          color: "#10b981",
          weight: 3.5,
          opacity: 0.8,
          dashArray: "6 6",
        }).addTo(group);
      }

      chronological.forEach((pt, idx) => {
        const isLatest = idx === chronological.length - 1;
        if (isLatest) return;

        const isFocused = focusedPoint && focusedPoint.timestamp === pt.timestamp;
        const waypoint = L.circleMarker([pt.latitude, pt.longitude], {
          radius: isFocused ? 8 : 5,
          color: isFocused ? "#f59e0b" : "#10b981",
          fillColor: isFocused ? "#fbbf24" : "#065f46",
          fillOpacity: 0.9,
          weight: 2,
        }).addTo(group);

        const gmapsHref = `https://www.google.com/maps?q=${pt.latitude},${pt.longitude}`;
        waypoint.bindPopup(`
          <div style="font-family: ui-sans-serif, system-ui, sans-serif; min-width: 190px; color: #0f172a;">
            <div style="font-weight: 700; font-size: 12px; margin-bottom: 4px;">Past Location #${idx + 1}</div>
            <div style="font-size: 11px; color: #334155;">Time: ${formatFullDateTime(pt.timestamp)}</div>
            <div style="font-size: 11px; font-family: monospace; margin-top: 4px;">${pt.latitude.toFixed(6)}, ${pt.longitude.toFixed(6)}</div>
            <div style="font-size: 11px; color: #475569;">Accuracy: ±${Math.round(pt.accuracy)}m | ${pt.provider}</div>
            <a href="${gmapsHref}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;color:#059669;font-weight:600;font-size:11px;text-decoration:underline;">Open in Google Maps &rarr;</a>
          </div>
        `);

        if (isFocused) {
          waypoint.openPopup();
        }
      });
    }

    // Accuracy radius around current location
    if (current.accuracy > 0) {
      L.circle([current.latitude, current.longitude], {
        radius: Math.min(current.accuracy, 500),
        color: "#10b981",
        fillColor: "#10b981",
        fillOpacity: 0.14,
        weight: 1.5,
      }).addTo(group);
    }

    // Live pulsing radar marker for current position
    const liveIcon = L.divIcon({
      className: "stealth-live-marker",
      html: `
        <div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
          <span style="position:absolute;width:28px;height:28px;border-radius:9999px;background:rgba(16,185,129,0.35);animation:stealthPulsePing 1.6s cubic-bezier(0,0,0.2,1) infinite;"></span>
          <span style="position:relative;width:14px;height:14px;border-radius:9999px;background:#10b981;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.45);"></span>
        </div>
      `,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });

    const gmapsLive = `https://www.google.com/maps?q=${current.latitude},${current.longitude}`;
    const liveMarker = L.marker([current.latitude, current.longitude], { icon: liveIcon }).addTo(group);
    liveMarker.bindPopup(`
      <div style="font-family: ui-sans-serif, system-ui, sans-serif; min-width: 210px; color: #0f172a;">
        <div style="font-weight: 700; font-size: 13px; color: #059669; margin-bottom: 4px;">Live Location (${current.deviceModel})</div>
        <div style="font-size: 11px; color: #334155;">Updated: ${formatFullDateTime(current.timestamp)}</div>
        <div style="font-size: 11px; font-family: monospace; margin-top: 4px;">${current.latitude.toFixed(6)}, ${current.longitude.toFixed(6)}</div>
        <div style="font-size: 11px; color: #475569;">Provider: ${current.provider} | Acc: ±${Math.round(current.accuracy)}m</div>
        <a href="${gmapsLive}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;color:#059669;font-weight:600;font-size:11px;text-decoration:underline;">Open in Google Maps &rarr;</a>
      </div>
    `);

    if (followLive || !hasAutoCenteredRef.current) {
      hasAutoCenteredRef.current = true;
      map.setView([current.latitude, current.longitude], Math.max(map.getZoom(), 15), {
        animate: true,
      });
    }
  }, [selectedDevice, focusedPoint, followLive, showHistoryPath]);

  // 4. Jump map to clicked historical coordinate
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusedPoint) return;
    map.setView([focusedPoint.latitude, focusedPoint.longitude], 17, { animate: true });
  }, [focusedPoint]);

  return (
    <div className="relative w-full h-[460px] sm:h-[520px] rounded-2xl overflow-hidden border border-[#222d34] bg-[#0b141a]">
      <div ref={containerRef} className="w-full h-full z-10" />
    </div>
  );
}
