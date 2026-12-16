"use client";

import { useState, useEffect, useCallback } from "react";
import { ref, onValue, set } from "firebase/database";
import { database, auth } from "@/lib/firebase/client";

function normalizeLocationPoint(raw, deviceId, fallbackKey = "") {
  if (!raw || typeof raw !== "object") return null;
  const lat = Number(raw.latitude ?? raw.lat);
  const lng = Number(raw.longitude ?? raw.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const timestamp = Number(raw.timestamp || raw.fix_time || fallbackKey) || Date.now();
  return {
    id: `${deviceId}_${timestamp}`,
    deviceId: raw.device_id || deviceId,
    deviceModel: raw.device_model || "Android Device",
    latitude: lat,
    longitude: lng,
    accuracy: Number(raw.accuracy) || 0,
    altitude: Number(raw.altitude) || 0,
    speed: Number(raw.speed) || 0,
    bearing: Number(raw.bearing) || 0,
    provider: raw.provider || "gps",
    transport: raw.transport || "firebase_websocket",
    timestamp,
  };
}

function parseDeviceLocationsSnapshot(val) {
  const devicesMap = new Map();
  if (!val || typeof val !== "object") return [];

  for (const [devId, devData] of Object.entries(val)) {
    if (!devData || typeof devData !== "object") continue;

    const currentPoint = normalizeLocationPoint(devData.current, devId);
    const historyPoints = [];
    const seenTs = new Set();

    if (devData.history && typeof devData.history === "object") {
      for (const [hKey, hVal] of Object.entries(devData.history)) {
        const pt = normalizeLocationPoint(hVal, devId, hKey);
        if (pt && !seenTs.has(pt.timestamp)) {
          seenTs.add(pt.timestamp);
          historyPoints.push(pt);
        }
      }
    }

    if (currentPoint && !seenTs.has(currentPoint.timestamp)) {
      historyPoints.push(currentPoint);
    }

    // Sort newest first for timeline display
    historyPoints.sort((a, b) => b.timestamp - a.timestamp);

    const latest = currentPoint || historyPoints[0] || null;
    if (latest || historyPoints.length > 0) {
      devicesMap.set(devId, {
        deviceId: devId,
        deviceModel: latest?.deviceModel || "Android Device",
        current: latest,
        history: historyPoints.slice(0, 200),
        lastUpdated: latest?.timestamp || 0,
        lastPingRequest: Number(devData.ping_request) || 0,
      });
    }
  }

  return Array.from(devicesMap.values()).sort((a, b) => b.lastUpdated - a.lastUpdated);
}

export function useLocationData() {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let isMounted = true;
    setLoading(true);

    // 1. Monitor Firebase RTDB WebSocket connection state
    const connectedRef = ref(database, ".info/connected");
    const unsubConn = onValue(connectedRef, (snap) => {
      if (isMounted) setWsConnected(Boolean(snap.val()));
    });

    // 2. Immediate REST preload for instant first render
    const fetchInitialRest = async () => {
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
        const authParam = token ? `?auth=${token}` : "";
        const res = await fetch(
          `https://stealthapp-50da2-default-rtdb.firebaseio.com/device_locations.json${authParam}`
        );
        const data = await res.json();
        if (isMounted && data && typeof data === "object" && !data.error) {
          setDevices(parseDeviceLocationsSnapshot(data));
          setLoading(false);
        } else if (isMounted && data === null) {
          setDevices([]);
          setLoading(false);
        }
      } catch (err) {
        // Real-time WebSocket listener will populate cleanly
      }
    };

    fetchInitialRest();

    // 3. Persistent Real-Time Firebase WebSocket listener
    const locRef = ref(database, "device_locations");
    const unsubLoc = onValue(
      locRef,
      (snapshot) => {
        if (!isMounted) return;
        try {
          const parsed = parseDeviceLocationsSnapshot(snapshot.val());
          setDevices(parsed);
          setLoading(false);
          setError(null);
        } catch (err) {
          setError(err.message);
          setLoading(false);
        }
      },
      (err) => {
        if (!isMounted) return;
        setError(err.message);
        setLoading(false);
      }
    );

    return () => {
      isMounted = false;
      unsubConn();
      unsubLoc();
    };
  }, []);

  const pingDeviceLocation = useCallback(async (deviceId) => {
    if (!deviceId) return false;
    try {
      await set(ref(database, `device_locations/${deviceId}/ping_request`), Date.now());
      return true;
    } catch (err) {
      return false;
    }
  }, []);

  return {
    devices,
    loading,
    wsConnected,
    error,
    pingDeviceLocation,
  };
}
