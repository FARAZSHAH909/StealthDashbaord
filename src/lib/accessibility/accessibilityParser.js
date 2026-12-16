/**
 * ENTERPRISE ACCESSIBILITY TELEMETRY PARSER & THREAD STITCHER
 *
 * Separates high-signal human-readable content (chat messages, replies, contact/phone info,
 * video titles, likes/views counts, media items) from Android UI chrome noise without dropping
 * any underlying data, and merges consecutive snapshots into deduplicated conversation/activity threads.
 */

const EXACT_UI_NOISE = new Set([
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
  "unread",
  "delivered",
  "read",
  "seen",
  "sent",
  "home",
  "chats",
  "updates",
  "calls",
  "communities",
  "reels",
  "profile",
  "shop",
  "menu",
  "share",
  "save",
  "bookmark",
  "subscribe",
  "subscribed",
  "notifications",
  "add a comment...",
  "write a comment...",
  "type a message",
  "message...",
  "message",
  "ask meta ai or search",
  "new chat",
  "status",
  "explore",
  "shorts",
  "subscriptions",
  "you",
  "library",
]);

const NOISE_PATTERNS = [
  /^(wi-fi|wifi|5g|4g|lte|battery|charging|alarm|bluetooth|signal)\b/i,
  /^\d{1,3}%$/,
  /^tab \d+ of \d+$/i,
  /^unread messages?$/i,
  /^\d+ unread messages?$/i,
  /^double tap to /i,
  /^swipe (up|down|left|right) /i,
  /^(button|image|icon)$/i,
];

const TIME_ONLY_REGEX = /^(\d{1,2}:\d{2}\s?(?:am|pm)?|\d{1,2}:\d{2})$/i;
const PHONE_REGEX = /(\+?\d[\d\s\-()]{6,18}\d)/;
const LIKES_REGEX = /(\d[\d.,]*\s*[kmb]?\s*likes?|liked by [^\n]+|^\s*liked\s*$)/i;
const VIEWS_REGEX = /(\d[\d.,]*\s*[kmb]?\s*views?)/i;
const COMMENTS_REGEX = /(\d[\d.,]*\s*[kmb]?\s*comments?)/i;
const DURATION_REGEX = /^\d{1,2}:\d{2}(?::\d{2})?$/;

export function categorizeApp(appPackage) {
  const pkg = (appPackage || "").toLowerCase();
  if (
    pkg.includes("whatsapp") ||
    pkg.includes("telegram") ||
    pkg.includes("messaging") ||
    pkg.includes("mms") ||
    pkg.includes("sms") ||
    pkg.includes("orca") ||
    pkg.includes("discord") ||
    pkg.includes("signal") ||
    pkg.includes("viber")
  ) {
    return "chat";
  }
  if (
    pkg.includes("instagram") ||
    pkg.includes("youtube") ||
    pkg.includes("tiktok") ||
    pkg.includes("musically") ||
    pkg.includes("facebook") ||
    pkg.includes("katana") ||
    pkg.includes("twitter") ||
    pkg.includes("snapchat") ||
    pkg.includes("reddit")
  ) {
    return "social_video";
  }
  if (
    pkg.includes("chrome") ||
    pkg.includes("browser") ||
    pkg.includes("firefox") ||
    pkg.includes("edge") ||
    pkg.includes("opera") ||
    pkg.includes("googlequicksearchbox")
  ) {
    return "browser";
  }
  return "app";
}

export function isNoiseText(text, role = "content") {
  if (!text) return true;
  const trimmed = String(text).trim();
  if (!trimmed) return true;
  if (role === "input" || trimmed.startsWith("hint:")) return false;
  const lower = trimmed.toLowerCase();
  if (EXACT_UI_NOISE.has(lower)) return true;
  for (const pat of NOISE_PATTERNS) {
    if (pat.test(trimmed)) return true;
  }
  // Single punctuation or single stray digit badge (e.g. notification dot "1")
  if (trimmed.length === 1 && !/[a-zA-Z0-9\u0600-\u06FF]/.test(trimmed)) return true;
  if (/^\d{1,2}$/.test(trimmed) && role === "content") return true;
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

export function extractContactAndPhone(windowTitle, headerLines) {
  const candidates = [windowTitle, ...(headerLines || [])].filter(Boolean);
  let phoneNumber = "";
  let contactName = windowTitle || "Active Screen";
  const statusNotes = [];

  for (const line of candidates) {
    const str = String(line).trim();
    if (!phoneNumber) {
      const m = str.match(PHONE_REGEX);
      if (m && m[1].replace(/\D/g, "").length >= 7) {
        phoneNumber = m[1].trim();
      }
    }
    if (/^(online|typing|recording|last seen|active\s)/i.test(str) && !statusNotes.includes(str)) {
      statusNotes.push(str);
    }
  }

  // If windowTitle looks like a phone number and we have a non-status header name, keep both
  if (PHONE_REGEX.test(contactName) && !phoneNumber) {
    phoneNumber = contactName;
  }

  return {
    contactName,
    phoneNumber,
    statusNote: statusNotes.join(" · "),
  };
}

export function extractEngagementMetrics(items) {
  const likes = [];
  const views = [];
  const comments = [];
  const durations = [];

  for (const it of items || []) {
    const t = String(it.text || "").trim();
    if (!t) continue;
    const likeMatch = t.match(LIKES_REGEX);
    if (likeMatch && !likes.includes(likeMatch[0])) likes.push(likeMatch[0]);
    const viewMatch = t.match(VIEWS_REGEX);
    if (viewMatch && !views.includes(viewMatch[0])) views.push(viewMatch[0]);
    const commentMatch = t.match(COMMENTS_REGEX);
    if (commentMatch && !comments.includes(commentMatch[0])) comments.push(commentMatch[0]);
    if (DURATION_REGEX.test(t) && !durations.includes(t)) durations.push(t);
  }

  return { likes, views, comments, durations };
}

export function parseScreenItems(rawItems, rawTexts, appPackage, windowTitle) {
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

  const cleanItems = [];
  const noiseItems = [];
  const headerLines = [];
  const inputDrafts = [];

  for (const item of sourceItems) {
    if (!item.text) continue;

    // Attach isolated chat timestamps onto the preceding message/media item
    if (TIME_ONLY_REGEX.test(item.text) && !item.viewId.includes("clock")) {
      if (cleanItems.length > 0 && !cleanItems[cleanItems.length - 1].time) {
        cleanItems[cleanItems.length - 1].time = item.text;
        continue;
      }
    }

    if (isNoiseText(item.text, item.role)) {
      noiseItems.push({ text: item.text, role: item.role, viewId: item.viewId });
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
      if (item.text === windowTitle) {
        continue;
      }
      if (!headerLines.includes(item.text) && item.text.length <= 140) {
        headerLines.push(item.text);
      }
      continue;
    }

    const isMedia = isMediaItemText(item.text, item.role);
    const displayText = isMedia ? cleanMediaLabel(item.text) || "Photo / Media item" : item.text;

    const prev = cleanItems[cleanItems.length - 1];
    if (prev && prev.text === displayText && prev.role === item.role) {
      continue;
    }

    cleanItems.push({
      text: displayText,
      role: item.role,
      isMedia,
      time: "",
      viewId: item.viewId,
    });
  }

  const category = categorizeApp(appPackage);
  const hasDirectionalBubbles = cleanItems.some(
    (e) =>
      e.role === "incoming" ||
      e.role === "outgoing" ||
      e.role === "media_incoming" ||
      e.role === "media_outgoing"
  );
  const isChatScreen = category === "chat" || (category === "social_video" && hasDirectionalBubbles);

  const contactInfo = extractContactAndPhone(windowTitle, headerLines);
  const engagement = extractEngagementMetrics(cleanItems);

  const lastMeaningful =
    [...cleanItems].reverse().find((e) => !TIME_ONLY_REGEX.test(e.text)) ||
    cleanItems[cleanItems.length - 1];

  const previewLine = lastMeaningful
    ? `${lastMeaningful.isMedia ? "[Media] " : ""}${lastMeaningful.text}`
    : inputDrafts[0]
    ? `Draft: ${inputDrafts[0]}`
    : headerLines[0] || "Screen active";

  return {
    category,
    isChatScreen,
    contactName: contactInfo.contactName,
    phoneNumber: contactInfo.phoneNumber,
    statusNote: contactInfo.statusNote,
    headerLines,
    cleanItems,
    noiseItems,
    inputDrafts,
    engagement,
    previewLine,
  };
}

/**
 * Merges chronological snapshots from the same (deviceId, appPackage, windowTitle)
 * into a single continuous thread, deduplicating overlapping messages/items cleanly.
 */
export function mergeSnapshotsIntoThreads(records) {
  if (!Array.isArray(records) || records.length === 0) return [];

  const threadMap = new Map();

  for (const rec of records) {
    const cleanTitle = (rec.windowTitle || "Active Screen").trim();
    const threadKey = `${rec.deviceId}::${rec.appPackage}::${cleanTitle.toLowerCase()}`;

    let thread = threadMap.get(threadKey);
    if (!thread) {
      thread = {
        threadKey,
        deviceId: rec.deviceId,
        deviceModel: rec.deviceModel,
        appPackage: rec.appPackage,
        windowTitle: cleanTitle,
        category: rec.readable?.category || categorizeApp(rec.appPackage),
        isChatScreen: Boolean(rec.readable?.isChatScreen),
        contactName: rec.readable?.contactName || cleanTitle,
        phoneNumber: rec.readable?.phoneNumber || "",
        statusNote: rec.readable?.statusNote || "",
        latestTimestamp: rec.timestamp,
        earliestTimestamp: rec.timestamp,
        previewLine: rec.readable?.previewLine || cleanTitle,
        snapshots: [],
      };
      threadMap.set(threadKey, thread);
    }

    thread.snapshots.push(rec);
    if (rec.timestamp > thread.latestTimestamp) {
      thread.latestTimestamp = rec.timestamp;
      thread.previewLine = rec.readable?.previewLine || thread.previewLine;
      if (rec.readable?.statusNote) thread.statusNote = rec.readable.statusNote;
    }
    if (rec.timestamp < thread.earliestTimestamp) {
      thread.earliestTimestamp = rec.timestamp;
    }
    if (!thread.phoneNumber && rec.readable?.phoneNumber) {
      thread.phoneNumber = rec.readable.phoneNumber;
    }
    if (rec.readable?.isChatScreen) {
      thread.isChatScreen = true;
    }
  }

  const threads = [];
  for (const thread of threadMap.values()) {
    // Sort snapshots oldest -> newest so messages stitch in natural chronological order
    const chronoSnapshots = [...thread.snapshots].sort((a, b) => a.timestamp - b.timestamp);

    const stitchedItems = [];
    const seenItemKeys = new Set();
    const stitchedNoise = [];
    const seenNoise = new Set();
    const latestButtons = chronoSnapshots[chronoSnapshots.length - 1]?.buttons || [];
    const latestDrafts = chronoSnapshots[chronoSnapshots.length - 1]?.readable?.inputDrafts || [];
    const headerLinesSet = new Set();

    for (const snap of chronoSnapshots) {
      const rd = snap.readable;
      if (!rd) continue;

      for (const hl of rd.headerLines || []) {
        headerLinesSet.add(hl);
      }

      for (const item of rd.cleanItems || []) {
        const dedupKey = `${item.role}::${item.text}::${item.time || ""}`;
        if (!seenItemKeys.has(dedupKey)) {
          seenItemKeys.add(dedupKey);
          stitchedItems.push({
            ...item,
            capturedAt: snap.timestamp,
          });
        }
      }

      for (const nz of rd.noiseItems || []) {
        const nKey = `${nz.role}::${nz.text}`;
        if (!seenNoise.has(nKey)) {
          seenNoise.add(nKey);
          stitchedNoise.push(nz);
        }
      }
    }

    const engagement = extractEngagementMetrics(stitchedItems);

    threads.push({
      ...thread,
      snapshotCount: thread.snapshots.length,
      snapshotsDesc: [...chronoSnapshots].reverse(),
      stitchedItems,
      noiseItems: stitchedNoise,
      buttons: latestButtons,
      inputDrafts: latestDrafts,
      headerLines: Array.from(headerLinesSet),
      engagement,
    });
  }

  threads.sort((a, b) => b.latestTimestamp - a.latestTimestamp);
  return threads;
}
