"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { ref, onValue, query, limitToLast } from "firebase/database";
import { database, auth } from "@/lib/firebase/client";
import { useKeyVault } from "@/lib/encryption/KeyVaultContext";
import { decryptVaultField } from "@/lib/encryption/vaultDecryptor";
import {
  parseScreenItems,
  mergeSnapshotsIntoThreads,
} from "@/lib/accessibility/accessibilityParser";

const MAX_EVENTS_IN_MEMORY = 600;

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

  return {
    events: events.slice(0, MAX_EVENTS_IN_MEMORY),
    statuses,
  };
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

function buildSnapshotSignature(parsed) {
  const topTs = parsed.events[0]?.timestamp || 0;
  const statusTs = parsed.statuses[0]?.updatedAt || 0;
  return `${parsed.events.length}:${topTs}:${parsed.statuses.length}:${statusTs}`;
}

export function useAccessibilityData(selectedDeviceId = null) {
  const [rawEvents, setRawEvents] = useState([]);
  const [deviceStatuses, setDeviceStatuses] = useState([]);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [error, setError] = useState(null);

  const { cryptoKey } = useKeyVault();
  const decryptionCacheRef = useRef(new Map());
  const lastSignatureRef = useRef("");

  // Clear decryption cache only if cryptoKey identity explicitly changes
  useEffect(() => {
    decryptionCacheRef.current.clear();
  }, [cryptoKey]);

  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    setError(null);
    lastSignatureRef.current = "";

    const connRef = ref(database, ".info/connected");
    const unsubConn = onValue(connRef, (snap) => {
      if (isMounted) setWsConnected(Boolean(snap.val()));
    });

    const dbPath = selectedDeviceId
      ? `accessibility_logs/${selectedDeviceId}`
      : "accessibility_logs";

    const applyParsedIfChanged = (parsed) => {
      const sig = buildSnapshotSignature(parsed);
      if (sig === lastSignatureRef.current) return;
      lastSignatureRef.current = sig;
      setRawEvents(parsed.events);
      setDeviceStatuses(parsed.statuses);
    };

    const fetchRestBackup = async () => {
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
        const authParam = token ? `?auth=${token}` : "";
        const url = `https://stealthapp-50da2-default-rtdb.firebaseio.com/${dbPath}.json${authParam}`;
        const res = await fetch(url);
        const data = await res.json();
        if (!isMounted) return;
        if (data && typeof data === "object" && !data.error) {
          applyParsedIfChanged(parseAccessibilitySnapshot(data, selectedDeviceId));
          setLoading(false);
        } else if (data === null) {
          applyParsedIfChanged({ events: [], statuses: [] });
          setLoading(false);
        }
      } catch {
        // Real-time WebSocket handles live updates
      }
    };

    fetchRestBackup();

    // Gentle 12s backup sync (only triggers React state update if data signature changed)
    const pollInterval = setInterval(() => {
      if (isMounted) fetchRestBackup();
    }, 12000);

    const baseRef = ref(database, dbPath);
    const dbTarget = selectedDeviceId ? query(baseRef, limitToLast(400)) : baseRef;

    const unsubDb = onValue(
      dbTarget,
      (snapshot) => {
        if (!isMounted) return;
        try {
          applyParsedIfChanged(parseAccessibilitySnapshot(snapshot.val(), selectedDeviceId));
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

  // Cached incremental decryption: decrypts each event once in O(1) lookup on subsequent updates
  useEffect(() => {
    let isCancelled = false;

    async function decryptIncremental() {
      if (!rawEvents.length) {
        if (!isCancelled) setRecords([]);
        return;
      }

      const cache = decryptionCacheRef.current;
      const out = await Promise.all(
        rawEvents.map(async (item) => {
          const cacheKey = `${item.deviceId}:${item.id}:${item.contentHash || item.timestamp}`;
          const cached = cache.get(cacheKey);
          if (cached) return cached;

          let windowTitle = "";
          let texts = [];
          let items = [];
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
              if (Array.isArray(parsedPayload.items)) {
                items = parsedPayload.items;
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

          const finalTitle = windowTitle || "Active Screen";
          const readable = parseScreenItems(items, texts, item.appPackage, finalTitle);

          const result = {
            ...item,
            windowTitle: finalTitle,
            texts,
            items,
            buttons,
            visitedNodes,
            truncated,
            isDecrypted,
            readable,
          };

          // Keep cache bounded to prevent unbounded growth in long-running tabs
          if (cache.size > MAX_EVENTS_IN_MEMORY * 2) {
            const oldestKey = cache.keys().next().value;
            cache.delete(oldestKey);
          }
          cache.set(cacheKey, result);
          return result;
        })
      );

      if (!isCancelled) {
        setRecords(out);
      }
    }

    decryptIncremental();
    return () => {
      isCancelled = true;
    };
  }, [rawEvents, cryptoKey]);

  const threads = useMemo(() => mergeSnapshotsIntoThreads(records), [records]);

  const stats = useMemo(() => {
    const uniqueApps = new Set(records.map((r) => r.appPackage)).size;
    const uniqueDevices = new Set([
      ...records.map((r) => r.deviceId),
      ...deviceStatuses.map((s) => s.deviceId),
    ]).size;
    const totalCleanLines = threads.reduce((sum, t) => sum + t.stitchedItems.length, 0);
    const totalNoiseLines = threads.reduce((sum, t) => sum + t.noiseItems.length, 0);
    const activeDevices = deviceStatuses.filter((s) => s.loggingActive).length;

    return {
      totalEvents: records.length,
      totalThreads: threads.length,
      uniqueApps,
      uniqueDevices,
      activeDevices,
      totalCleanLines,
      totalNoiseLines,
    };
  }, [records, threads, deviceStatuses]);

  return {
    threads,
    records,
    deviceStatuses,
    stats,
    loading,
    wsConnected,
    error,
  };
}
