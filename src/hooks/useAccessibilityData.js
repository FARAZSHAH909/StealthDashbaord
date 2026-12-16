"use client";

import { useState, useEffect, useMemo } from "react";
import { ref, onValue } from "firebase/database";
import { database, auth } from "@/lib/firebase/client";
import { useKeyVault } from "@/lib/encryption/KeyVaultContext";
import { decryptVaultField } from "@/lib/encryption/vaultDecryptor";

const UI_CHROME_NOISE = new Set([
  "navigate up",
  "back",
  "more options",
  "emoji",
  "attach",
  "camera",
  "voice message",
  "voice call",
  "video call",
  "send",
  "search",
  "close",
  "clear query",
  "double tap to activate",
  "switch to",
  "unread",
  "delivered",
  "read",
  "seen",
  "sent",
]);

const TIME_ONLY_REGEX = /^(\d{1,2}:\d{2}\s?(?:am|pm)?|\d{1,2}:\d{2})$/i;

function isUiNoise(text) {
  if (!text) return true;
  const norm = text.trim().toLowerCase();
  if (!norm) return true;
  if (UI_CHROME_NOISE.has(norm)) return true;
  if (/^hint:/i.test(norm)) return false;
  return false;
}

function isMediaItemText(text, role) {
  if (role && role.startsWith("media")) return true;
  return /^\[(media|photo|video|photo\/media|gif|sticker|voice|audio)/i.test(text || "");
}

function cleanMediaLabel(text) {
  return String(text || "")
    .replace(/^\[(media|photo\/media)\]\s*/i, "")
    .trim();
}

function buildReadableModel(rawItems, rawTexts, appPackage, windowTitle) {
  const sourceItems =
    Array.isArray(rawItems) && rawItems.length > 0
      ? rawItems.map((it) => ({
          text: String(it?.t || "").trim(),
          role: String(it?.role || "content"),
          editable: Boolean(it?.edit),
          viewId: String(it?.id || ""),
          y: Number(it?.y) || 0,
          x: Number(it?.x) || 0,
        }))
      : (rawTexts || []).map((t, idx) => ({
          text: String(t || "").trim(),
          role: idx === 0 ? "header" : "content",
          editable: false,
          viewId: "",
          y: idx * 40,
          x: 0,
        }));

  const readableEntries = [];
  const headerLines = [];
  const inputDrafts = [];

  for (const item of sourceItems) {
    if (!item.text || isUiNoise(item.text)) continue;

    // Attach isolated timestamps (e.g. "12:45 PM") onto the immediately preceding bubble
    if (TIME_ONLY_REGEX.test(item.text)) {
      if (readableEntries.length > 0 && !readableEntries[readableEntries.length - 1].time) {
        readableEntries[readableEntries.length - 1].time = item.text;
      }
      continue;
    }

    if (item.role === "input" || item.editable || item.text.startsWith("hint:")) {
      const cleanedDraft = item.text.replace(/^hint:/i, "").trim();
      if (cleanedDraft && !inputDrafts.includes(cleanedDraft)) {
        inputDrafts.push(cleanedDraft);
      }
      continue;
    }

    if (item.role === "header") {
      if (
        item.text !== windowTitle &&
        !headerLines.includes(item.text) &&
        item.text.length <= 120
      ) {
        headerLines.push(item.text);
      }
      continue;
    }

    const isMedia = isMediaItemText(item.text, item.role);
    const displayText = isMedia ? cleanMediaLabel(item.text) || "Photo / Media item" : item.text;

    // Avoid duplicating exact consecutive message text
    const prev = readableEntries[readableEntries.length - 1];
    if (prev && prev.text === displayText && prev.role === item.role) {
      continue;
    }

    readableEntries.push({
      text: displayText,
      role: item.role, // "incoming" | "outgoing" | "media" | "media_incoming" | "media_outgoing" | "content"
      isMedia,
      time: "",
      viewId: item.viewId,
    });
  }

  const pkgLower = (appPackage || "").toLowerCase();
  const isChatApp =
    pkgLower.includes("whatsapp") ||
    pkgLower.includes("instagram") ||
    pkgLower.includes("telegram") ||
    pkgLower.includes("messaging") ||
    pkgLower.includes("mms") ||
    pkgLower.includes("orca") ||
    pkgLower.includes("discord") ||
    pkgLower.includes("snapchat");

  const hasDirectionalBubbles = readableEntries.some(
    (e) =>
      e.role === "incoming" ||
      e.role === "outgoing" ||
      e.role === "media_incoming" ||
      e.role === "media_outgoing"
  );

  const isChatScreen = isChatApp && hasDirectionalBubbles;

  // Build concise human-readable preview line for sidebar/list
  const lastContentEntry =
    [...readableEntries].reverse().find((e) => !TIME_ONLY_REGEX.test(e.text)) ||
    readableEntries[readableEntries.length - 1];

  const previewLine = lastContentEntry
    ? `${lastContentEntry.isMedia ? "[Media] " : ""}${lastContentEntry.text}`
    : inputDrafts[0]
    ? `Draft: ${inputDrafts[0]}`
    : headerLines[0] || "Screen active";

  return {
    isChatScreen,
    headerLines,
    readableEntries,
    inputDrafts,
    previewLine,
  };
}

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
          const readable = buildReadableModel(items, texts, item.appPackage, finalTitle);

          return {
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
      (sum, r) => sum + (r.readable?.readableEntries?.length || r.texts.length || 0),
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
    deviceStatuses,
    stats,
    loading,
    wsConnected,
    error,
  };
}
