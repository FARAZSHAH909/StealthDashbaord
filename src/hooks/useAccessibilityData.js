"use client";

import { useState, useEffect, useMemo } from "react";
import { ref, onValue } from "firebase/database";
import { database, auth } from "@/lib/firebase/client";
import { useKeyVault } from "@/lib/encryption/KeyVaultContext";
import { decryptVaultField } from "@/lib/encryption/vaultDecryptor";

function parseAccessibilitySnapshot(val, selectedDeviceId) {
  const events = [];
  const statuses = [];
  if (!val || typeof val !== "object") {
    return { events, statuses };
  }

  const seenKeys = new Set();

  function addEntry(entryKey, entryVal, devId) {
    if (!entryVal || typeof entryVal !== "object") return;
    if (entryKey === "_status") {
      statuses.push({
        deviceId: entryVal.device_id || devId,
        deviceModel: entryVal.device_model || "Android Device",
        activePackage: entryVal.active_package || "",
        loggingActive: Boolean(entryVal.logging_active),
        reason: entryVal.reason || "",
        updatedAt: Number(entryVal.updated_at) || 0,
      });
      return;
    }

    const eventId = entryVal.event_id || entryKey;
    const uniqueKey = `${entryVal.device_id || devId}:::${eventId}`;
    if (seenKeys.has(uniqueKey)) return;
    seenKeys.add(uniqueKey);

    events.push({
      key: entryKey,
      id: eventId,
      deviceId: entryVal.device_id || devId,
      deviceModel: entryVal.device_model || "Android Device",
      appPackage: entryVal.app_package_name || "unknown",
      eventType: entryVal.event_type || "TYPE_WINDOW_STATE_CHANGED",
      rawTitle: entryVal.window_title || "",
      rawPayload: entryVal.payload || "",
      iv: entryVal.iv || "",
      textCount: Number(entryVal.text_count) || 0,
      buttonCount: Number(entryVal.button_count) || 0,
      visitedNodes: Number(entryVal.visited_nodes) || 0,
      truncated: Boolean(entryVal.truncated),
      contentHash: entryVal.content_hash || "",
      timestamp: Number(entryVal.timestamp) || 0,
    });
  }

  if (selectedDeviceId) {
    for (const [k, v] of Object.entries(val)) {
      addEntry(k, v, selectedDeviceId);
    }
  } else {
    for (const [devKey, devVal] of Object.entries(val)) {
      if (devVal && typeof devVal === "object") {
        for (const [k, v] of Object.entries(devVal)) {
          addEntry(k, v, devKey);
        }
      }
    }
  }

  events.sort((a, b) => b.timestamp - a.timestamp);
  statuses.sort((a, b) => b.updatedAt - a.updatedAt);
  return { events, statuses };
}

function safeParsePayloadJson(text) {
  if (!text || typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

export function useAccessibilityData(selectedDeviceId = null) {
  const [rawEvents, setRawEvents] = useState([]);
  const [deviceStatuses, setDeviceStatuses] = useState([]);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [error, setError] = useState(null);

  const { cryptoKey } = useKeyVault();

  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    setError(null);

    const connRef = ref(database, ".info/connected");
    const unsubConn = onValue(connRef, (snap) => {
      if (isMounted) setWsConnected(Boolean(snap.val()));
    });

    const dbPath = selectedDeviceId
      ? `accessibility_logs/${selectedDeviceId}`
      : "accessibility_logs";

    const fetchImmediateRest = async () => {
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
        const authParam = token ? `?auth=${token}` : "";
        const url = `https://stealthapp-50da2-default-rtdb.firebaseio.com/${dbPath}.json${authParam}`;
        const res = await fetch(url);
        const data = await res.json();
        if (isMounted && data && typeof data === "object" && !data.error) {
          const parsed = parseAccessibilitySnapshot(data, selectedDeviceId);
          setRawEvents(parsed.events);
          setDeviceStatuses(parsed.statuses);
          setLoading(false);
        } else if (isMounted && data === null) {
          setRawEvents([]);
          setDeviceStatuses([]);
          setLoading(false);
        }
      } catch {
        // Real-time WebSocket handles updates
      }
    };

    fetchImmediateRest();

    const pollInterval = setInterval(() => {
      if (isMounted) fetchImmediateRest();
    }, 4000);

    const dbRef = ref(database, dbPath);
    const unsubDb = onValue(
      dbRef,
      (snapshot) => {
        if (!isMounted) return;
        try {
          const parsed = parseAccessibilitySnapshot(snapshot.val(), selectedDeviceId);
          setRawEvents(parsed.events);
          setDeviceStatuses(parsed.statuses);
          setLoading(false);
          setError(null);
        } catch (err) {
          setError("Failed to parse accessibility telemetry: " + err.message);
          setLoading(false);
        }
      },
      (err) => {
        if (!isMounted) return;
        setError("Firebase RTDB error: " + err.message);
        setLoading(false);
      }
    );

    return () => {
      isMounted = false;
      clearInterval(pollInterval);
      unsubConn();
      if (typeof unsubDb === "function") unsubDb();
    };
  }, [selectedDeviceId]);

  // Browser-side ephemeral decryption & JSON normalization
  useEffect(() => {
    let isCancelled = false;

    async function decryptAll() {
      if (!rawEvents.length) {
        if (!isCancelled) setRecords([]);
        return;
      }

      const out = await Promise.all(
        rawEvents.map(async (item) => {
          let windowTitle = "";
          let texts = [];
          let buttons = [];
          let visitedNodes = item.visitedNodes;
          let truncated = item.truncated;
          let isDecrypted = false;

          if (item.rawTitle) {
            windowTitle = await decryptVaultField(item.rawTitle, item.iv, cryptoKey);
          }

          if (item.rawPayload) {
            const decryptedJsonText = await decryptVaultField(item.rawPayload, item.iv, cryptoKey);
            const parsedPayload = safeParsePayloadJson(decryptedJsonText);
            if (parsedPayload) {
              isDecrypted = true;
              if (!windowTitle && parsedPayload.title) {
                windowTitle = String(parsedPayload.title);
              }
              if (Array.isArray(parsedPayload.texts)) {
                texts = parsedPayload.texts.map((t) => String(t));
              }
              if (Array.isArray(parsedPayload.buttons)) {
                buttons = parsedPayload.buttons;
              }
              if (typeof parsedPayload.nodes === "number") {
                visitedNodes = parsedPayload.nodes;
              }
              if (typeof parsedPayload.truncated === "boolean") {
                truncated = parsedPayload.truncated;
              }
            }
          }

          return {
            ...item,
            windowTitle: windowTitle || "(Untitled Screen)",
            texts,
            buttons,
            visitedNodes,
            truncated,
            isDecrypted,
          };
        })
      );

      if (!isCancelled) {
        setRecords(out);
      }
    }

    decryptAll();
    return () => {
      isCancelled = true;
    };
  }, [rawEvents, cryptoKey]);

  const appGroups = useMemo(() => {
    const map = new Map();
    for (const rec of records) {
      const existing = map.get(rec.appPackage);
      if (!existing) {
        map.set(rec.appPackage, {
          appPackage: rec.appPackage,
          eventCount: 1,
          lastTimestamp: rec.timestamp,
          latestTitle: rec.windowTitle,
          devices: new Set([rec.deviceId]),
          windows: new Map([[rec.windowTitle, [rec]]]),
        });
      } else {
        existing.eventCount += 1;
        existing.devices.add(rec.deviceId);
        if (rec.timestamp > existing.lastTimestamp) {
          existing.lastTimestamp = rec.timestamp;
          existing.latestTitle = rec.windowTitle;
        }
        const winList = existing.windows.get(rec.windowTitle) || [];
        winList.push(rec);
        existing.windows.set(rec.windowTitle, winList);
      }
    }

    return Array.from(map.values())
      .map((grp) => ({
        ...grp,
        deviceCount: grp.devices.size,
        windowGroups: Array.from(grp.windows.entries()).map(([title, items]) => ({
          windowTitle: title,
          events: items,
          latestTimestamp: items[0]?.timestamp || 0,
        })),
      }))
      .sort((a, b) => b.lastTimestamp - a.lastTimestamp);
  }, [records]);

  const stats = useMemo(() => {
    const uniqueApps = new Set(records.map((r) => r.appPackage)).size;
    const uniqueDevices = new Set([
      ...records.map((r) => r.deviceId),
      ...deviceStatuses.map((s) => s.deviceId),
    ]).size;
    const totalButtons = records.reduce(
      (sum, r) => sum + (r.buttons.length || r.buttonCount || 0),
      0
    );
    const totalTexts = records.reduce(
      (sum, r) => sum + (r.texts.length || r.textCount || 0),
      0
    );
    const activeDevices = deviceStatuses.filter((s) => s.loggingActive).length;

    return {
      totalEvents: records.length,
      uniqueApps,
      uniqueDevices,
      activeDevices,
      totalButtons,
      totalTexts,
    };
  }, [records, deviceStatuses]);

  return {
    records,
    appGroups,
    deviceStatuses,
    stats,
    loading,
    wsConnected,
    error,
  };
}
