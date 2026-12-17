/**
 * DETERMINISTIC ENTERPRISE ACCESSIBILITY TELEMETRY PARSER & THREAD ORGANIZER (ZERO AI)
 *
 * Uses strict structural, spatial (x/y), resource-id, and pattern rules in pure JS to:
 * 1. Auto-detect real Contact / Sender / Screen Headings (e.g. "Zong", contact names, video titles)
 *    even when Android's Accessibility windowTitle was generic ("Messages", "WhatsApp", "Active Screen").
 * 2. Classify raw nodes into clear semantic kinds:
 *    - date_divider ("Today", "Yesterday", "Tue, Dec 16")
 *    - heading (section titles, card headings, promoter headers)
 *    - inbox_row (TalkBack/list rows split into Sender + Preview + Time)
 *    - incoming / outgoing / content (clean readable messages)
 *    - media / media_incoming / media_outgoing
 *    - action_cta ("View details", "Subscribe", "Learn more")
 *    - channel_meta ("Texting with Zong (SMS/MMS)", "SIM 1", "End-to-end encrypted")
 *    - noise (Android UI chrome separated cleanly without losing data)
 * 3. Organize threads cleanly per App -> Screen/Contact -> Chronological Events.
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
  "text message",
  "message...",
  "message",
  "ask meta ai or search",
  "new chat",
  "start chat",
  "status",
  "explore",
  "shorts",
  "subscriptions",
  "you",
  "library",
  "switch sim",
  "all",
  "personal",
  "business",
  "filters",
  "archive",
  "archived",
]);

const GENERIC_SCREEN_TITLES = new Set([
  "",
  "active screen",
  "whatsapp",
  "whatsapp business",
  "messages",
  "messaging",
  "sms",
  "samsung messages",
  "instagram",
  "telegram",
  "youtube",
  "youtube music",
  "facebook",
  "messenger",
  "chrome",
  "gmail",
  "google",
  "google search",
  "tiktok",
  "snapchat",
  "settings",
  "home",
  "chats",
  "calls",
  "updates",
  "search",
  "explore",
  "shorts",
  "reels",
  "you",
  "unread",
  "navigate up",
  "back",
]);

const NOISE_PATTERNS = [
  /^(wi-fi|wifi|5g|4g|lte|volte|battery|charging|alarm|bluetooth|signal)\b/i,
  /^\d{1,3}%$/,
  /^tab \d+ of \d+$/i,
  /^unread messages?$/i,
  /^\d+ unread messages?$/i,
  /^double[\s-]tap to /i,
  /^swipe (up|down|left|right) /i,
  /^(button|image|icon)$/i,
  /^(sim\s*[12]|esim)$/i,
];

const CTA_PATTERNS = [
  /^(view|view details|see more|read more|learn more|activate|subscribe now|unsubscribe|buy now|recharge|get offer|claim|open|reply|call back|copy code|copy otp|mark as read|block|report spam|not spam)$/i,
];

const CHANNEL_META_PATTERNS = [
  /^(texting with|chatting with|messaging with)\s+/i,
  /^(text\s*\(?sms\/mms\)?|sms\/mms|rcs message|sms message|encrypted by|messages and calls are end-to-end encrypted)/i,
  /^(only people in this chat|tap for contact info|business account|official business account)/i,
];

const TIME_ONLY_REGEX = /^(\d{1,2}:\d{2}\s?(?:am|pm)?|\d{1,2}:\d{2})$/i;
const DATE_DIVIDER_REGEX =
  /^(today|yesterday|tomorrow|(?:mon|tue|wed|thu|fri|sat|sun)(?:day)?(?:,\s*[a-z]{3,9}\s+\d{1,2}(?:,\s*\d{2,4})?)?|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:\s+\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}(?:,\s*\d{2,4})?|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})(?:\s*[·•,]\s*\d{1,2}:\d{2}\s?(?:am|pm)?)?$/i;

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
    pkg.includes("mlite") ||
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
  if (trimmed.length === 1 && !/[a-zA-Z0-9\u0600-\u06FF]/.test(trimmed)) return true;
  if (/^\d{1,2}$/.test(trimmed) && role === "content") return true;
  return false;
}

export function isGenericWindowTitle(title, appPackage = "") {
  const clean = String(title || "").trim().toLowerCase();
  if (!clean) return true;
  if (appPackage && clean === appPackage.toLowerCase()) return true;
  if (GENERIC_SCREEN_TITLES.has(clean)) return true;
  if (TIME_ONLY_REGEX.test(clean) || DATE_DIVIDER_REGEX.test(clean)) return true;
  if (/^\d{1,3}%$/.test(clean)) return true;
  return false;
}

function isActionCta(text) {
  const trimmed = String(text || "").trim();
  return CTA_PATTERNS.some((pat) => pat.test(trimmed));
}

function isChannelMeta(text) {
  const trimmed = String(text || "").trim();
  return CHANNEL_META_PATTERNS.some((pat) => pat.test(trimmed));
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

function stripTextingPrefix(title) {
  const raw = String(title || "").trim();
  const m = raw.match(/^(?:texting with|chatting with|messaging with)\s+(.+)$/i);
  if (!m) return { clean: raw, channelHint: "" };
  const inner = m[1].trim();
  const paren = inner.match(/^(.+?)\s*\(([^)]+)\)$/);
  if (paren) {
    return { clean: paren[1].trim(), channelHint: paren[2].trim() };
  }
  return { clean: inner, channelHint: "" };
}

/**
 * Splits concatenated Android TalkBack/Accessibility list strings like:
 * "Zong, 2:15 PM, Your daily data offer..." or "Ali Khan · 10:42 AM · Salam"
 */
export function parseInboxRowCandidate(text) {
  const str = String(text || "").trim();
  if (!str || str.length < 8) return null;

  const parts = str
    .split(/\s*(?:\n|•|·|,\s+)/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length < 2) return null;

  const timeIdx = parts.findIndex(
    (p, idx) => idx > 0 && (TIME_ONLY_REGEX.test(p) || /^(today|yesterday)$/i.test(p))
  );
  const hasUnread = parts.some((p) => /^(\d+\s+)?unread(\s+messages?)?$/i.test(p));

  if (timeIdx === -1 && !hasUnread && parts.length < 3) {
    return null;
  }

  const sender = parts[0];
  if (!sender || sender.length > 45 || TIME_ONLY_REGEX.test(sender)) return null;

  const time = timeIdx >= 0 ? parts[timeIdx] : "";
  const remaining = parts.filter(
    (p, idx) =>
      idx !== 0 &&
      idx !== timeIdx &&
      !/^(\d+\s+)?unread(\s+messages?)?$/i.test(p)
  );

  if (remaining.length === 0) return null;

  return {
    sender,
    time,
    preview: remaining.join(" · "),
    unread: hasUnread || /\bunread\b/i.test(str),
  };
}

/**
 * Deterministic rule-based resolver for the true Contact / Heading / Screen Title.
 */
export function resolveScreenHeading(appPackage, rawWindowTitle, sourceItems) {
  const stripped = stripTextingPrefix(rawWindowTitle);
  const channelNotes = stripped.channelHint ? [stripped.channelHint] : [];

  if (!isGenericWindowTitle(stripped.clean, appPackage)) {
    return {
      resolvedTitle: stripped.clean,
      channelNotes,
    };
  }

  // Infer true heading deterministically from header nodes or earliest top-Y clean label
  const candidates = [];
  for (const it of sourceItems || []) {
    if (!it || !it.text || it.editable) continue;
    const t = it.text.trim();
    if (!t || t.length > 64) continue;
    const s = stripTextingPrefix(t);
    if (s.channelHint && !channelNotes.includes(s.channelHint)) {
      channelNotes.push(s.channelHint);
    }
    const candidate = s.clean;
    if (
      isNoiseText(candidate, it.role) ||
      isGenericWindowTitle(candidate, appPackage) ||
      isActionCta(candidate) ||
      isChannelMeta(candidate) ||
      isMediaItemText(candidate, it.role) ||
      TIME_ONLY_REGEX.test(candidate) ||
      DATE_DIVIDER_REGEX.test(candidate) ||
      (it.role !== "header" && parseInboxRowCandidate(candidate) !== null)
    ) {
      continue;
    }
    candidates.push({ text: candidate, role: it.role, y: Number(it.y) || 0 });
  }

  const headerFirst = candidates.find((c) => c.role === "header");
  if (headerFirst) {
    return { resolvedTitle: headerFirst.text, channelNotes };
  }
  const topCandidate = candidates.find((c) => c.y <= 520) || candidates[0];
  if (topCandidate) {
    return { resolvedTitle: topCandidate.text, channelNotes };
  }

  return {
    resolvedTitle: stripped.clean || "Active Screen",
    channelNotes,
  };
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
    if (/^(online|typing|recording|last seen|active\s|verified|official)/i.test(str) && !statusNotes.includes(str)) {
      statusNotes.push(str);
    }
  }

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

  const { resolvedTitle, channelNotes } = resolveScreenHeading(appPackage, windowTitle, sourceItems);

  const cleanItems = [];
  const noiseItems = [];
  const headerLines = [];
  const inputDrafts = [];
  const channelMeta = [...channelNotes];
  const actionChips = [];

  const category = categorizeApp(appPackage);

  for (let i = 0; i < sourceItems.length; i++) {
    const item = sourceItems[i];
    if (!item.text) continue;

    // 1. Attach isolated message timestamps to the previous message/media entry
    if (TIME_ONLY_REGEX.test(item.text) && !item.viewId.includes("clock")) {
      if (cleanItems.length > 0 && !cleanItems[cleanItems.length - 1].time && cleanItems[cleanItems.length - 1].kind !== "date_divider") {
        cleanItems[cleanItems.length - 1].time = item.text;
        continue;
      }
      noiseItems.push({ text: item.text, role: item.role, viewId: item.viewId });
      continue;
    }

    // 2. Carrier / Encryption / Channel metadata pills (strip from body cleanly)
    if (isChannelMeta(item.text)) {
      const stripped = stripTextingPrefix(item.text);
      const label = stripped.channelHint || item.text;
      if (label && !channelMeta.includes(label)) {
        channelMeta.push(label);
      }
      noiseItems.push({ text: item.text, role: "channel_meta", viewId: item.viewId });
      continue;
    }

    // 3. Separate UI Chrome Noise cleanly (never deleted)
    if (isNoiseText(item.text, item.role)) {
      noiseItems.push({ text: item.text, role: item.role, viewId: item.viewId });
      continue;
    }

    // 4. Separate Composer / Search Input Drafts
    if (item.role === "input" || item.editable || item.text.startsWith("hint:")) {
      const cleanedDraft = item.text.replace(/^hint:/i, "").trim();
      if (cleanedDraft && !isNoiseText(cleanedDraft, "content") && !inputDrafts.includes(cleanedDraft)) {
        inputDrafts.push(cleanedDraft);
      }
      continue;
    }

    // 5. Deduplicate main resolved heading from repeating inside body list
    if (item.text.toLowerCase() === resolvedTitle.toLowerCase()) {
      continue;
    }

    // 6. Top header lines (subtitles like phone number, online status, URL bar)
    if (item.role === "header") {
      if (!headerLines.includes(item.text) && item.text.length <= 140) {
        headerLines.push(item.text);
      }
      continue;
    }

    // 7. Date dividers ("Today", "Yesterday", "Tue, Dec 16")
    if (DATE_DIVIDER_REGEX.test(item.text)) {
      const prev = cleanItems[cleanItems.length - 1];
      if (!prev || prev.kind !== "date_divider" || prev.text !== item.text) {
        cleanItems.push({
          kind: "date_divider",
          text: item.text,
          role: "date",
          isMedia: false,
          time: "",
          viewId: item.viewId,
        });
      }
      continue;
    }

    // 8. Short CTA buttons / links inside offers or feeds
    if (isActionCta(item.text)) {
      if (!actionChips.includes(item.text)) actionChips.push(item.text);
      cleanItems.push({
        kind: "action_cta",
        text: item.text,
        role: item.role,
        isMedia: false,
        time: "",
        viewId: item.viewId,
      });
      continue;
    }

    // 9. Media nodes
    const isMedia = isMediaItemText(item.text, item.role);
    if (isMedia) {
      const displayText = cleanMediaLabel(item.text) || "Photo / Media item";
      const prev = cleanItems[cleanItems.length - 1];
      if (prev && prev.text === displayText && prev.role === item.role) continue;
      cleanItems.push({
        kind: "media",
        text: displayText,
        role: item.role,
        isMedia: true,
        time: "",
        viewId: item.viewId,
      });
      continue;
    }

    // 10. Concatenated Inbox List Rows (when app isn't showing directional bubbles)
    if (category === "chat" && item.role === "content") {
      const parsedRow = parseInboxRowCandidate(item.text);
      if (parsedRow) {
        cleanItems.push({
          kind: "inbox_row",
          text: parsedRow.preview,
          sender: parsedRow.sender,
          unread: parsedRow.unread,
          role: item.role,
          isMedia: false,
          time: parsedRow.time,
          viewId: item.viewId,
        });
        continue;
      }
    }

    // 11. Short standalone section headings inside general/carrier/feed screens
    const idLower = (item.viewId || "").toLowerCase();
    const isExplicitHeading =
      idLower.includes("title") ||
      idLower.includes("heading") ||
      idLower.includes("header") ||
      idLower.includes("subject") ||
      idLower.includes("sender");

    const nextItem = sourceItems[i + 1];
    const nextLooksLikeBody =
      nextItem &&
      nextItem.text &&
      nextItem.text.length > item.text.length + 12 &&
      !TIME_ONLY_REGEX.test(nextItem.text);

    const looksLikeHeading =
      item.role === "content" &&
      !PHONE_REGEX.test(item.text) &&
      item.text.length >= 2 &&
      item.text.length <= 42 &&
      !/[.!?]$/.test(item.text) &&
      (isExplicitHeading || (category !== "chat" && nextLooksLikeBody));

    const kind =
      item.role === "incoming" || item.role === "outgoing"
        ? item.role
        : looksLikeHeading
        ? "heading"
        : "message";

    const prev = cleanItems[cleanItems.length - 1];
    if (prev && prev.text === item.text && prev.role === item.role && prev.kind === kind) {
      continue;
    }

    cleanItems.push({
      kind,
      text: item.text,
      role: item.role,
      isMedia: false,
      time: "",
      viewId: item.viewId,
    });
  }

  const hasDirectionalBubbles = cleanItems.some(
    (e) =>
      e.role === "incoming" ||
      e.role === "outgoing" ||
      e.role === "media_incoming" ||
      e.role === "media_outgoing"
  );
  const inboxRowCount = cleanItems.filter((e) => e.kind === "inbox_row").length;
  const hasComposerDraft = inputDrafts.length > 0;

  let screenType = "app_screen";
  if ((category === "chat" && (hasDirectionalBubbles || hasComposerDraft)) || (category === "social_video" && hasDirectionalBubbles)) {
    screenType = "chat_thread";
  } else if (category === "chat" && (inboxRowCount >= 1 || !hasDirectionalBubbles)) {
    screenType = inboxRowCount >= 1 ? "inbox_list" : "chat_thread";
  } else if (category === "social_video") {
    screenType = "social_feed";
  } else if (category === "browser") {
    screenType = "browser_page";
  }

  const isChatScreen = screenType === "chat_thread";
  const contactInfo = extractContactAndPhone(resolvedTitle, headerLines);
  const engagement = extractEngagementMetrics(cleanItems);

  const lastMeaningful =
    [...cleanItems].reverse().find((e) => e.kind !== "date_divider" && e.kind !== "action_cta") ||
    cleanItems[cleanItems.length - 1];

  const previewLine = lastMeaningful
    ? lastMeaningful.kind === "inbox_row"
      ? `${lastMeaningful.sender}: ${lastMeaningful.text}`
      : `${lastMeaningful.isMedia ? "[Media] " : ""}${lastMeaningful.text}`
    : inputDrafts[0]
    ? `Draft: ${inputDrafts[0]}`
    : headerLines[0] || "Screen active";

  return {
    category,
    screenType,
    isChatScreen,
    resolvedTitle,
    contactName: contactInfo.contactName,
    phoneNumber: contactInfo.phoneNumber,
    statusNote: contactInfo.statusNote,
    channelMeta,
    headerLines,
    cleanItems,
    noiseItems,
    inputDrafts,
    actionChips,
    engagement,
    previewLine,
  };
}

/**
 * Merges chronological snapshots from the same (deviceId, appPackage, resolvedTitle)
 * into a clean structured thread, never mixing WhatsApp vs WhatsApp Business or unrelated screens.
 */
export function mergeSnapshotsIntoThreads(records) {
  if (!Array.isArray(records) || records.length === 0) return [];

  const threadMap = new Map();

  for (const rec of records) {
    const cleanTitle = (rec.readable?.resolvedTitle || rec.windowTitle || "Active Screen").trim();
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
        screenType: rec.readable?.screenType || "app_screen",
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
      if (rec.readable?.screenType) thread.screenType = rec.readable.screenType;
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
    const chronoSnapshots = [...thread.snapshots].sort((a, b) => a.timestamp - b.timestamp);

    const stitchedItems = [];
    const seenItemKeys = new Set();
    const stitchedNoise = [];
    const seenNoise = new Set();
    const latestButtons = chronoSnapshots[chronoSnapshots.length - 1]?.buttons || [];
    const latestDrafts = chronoSnapshots[chronoSnapshots.length - 1]?.readable?.inputDrafts || [];
    const headerLinesSet = new Set();
    const channelMetaSet = new Set();

    for (const snap of chronoSnapshots) {
      const rd = snap.readable;
      if (!rd) continue;

      for (const hl of rd.headerLines || []) {
        headerLinesSet.add(hl);
      }
      for (const cm of rd.channelMeta || []) {
        channelMetaSet.add(cm);
      }

      for (const item of rd.cleanItems || []) {
        const dedupKey = `${item.kind || ""}::${item.role}::${item.sender || ""}::${item.text}::${item.time || ""}`;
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
      channelMeta: Array.from(channelMetaSet),
      engagement,
    });
  }

  threads.sort((a, b) => b.latestTimestamp - a.latestTimestamp);
  return threads;
}

/**
 * Groups merged threads strictly by exact appPackage so WhatsApp, WhatsApp Business,
 * SMS Messages, Instagram, YouTube, Gmail, etc. stay cleanly organized.
 */
export function groupThreadsByApp(threads) {
  if (!Array.isArray(threads)) return [];
  const map = new Map();
  for (const t of threads) {
    const pkg = t.appPackage || "unknown";
    let group = map.get(pkg);
    if (!group) {
      group = {
        appPackage: pkg,
        threadCount: 0,
        itemCount: 0,
        latestTimestamp: t.latestTimestamp,
      };
      map.set(pkg, group);
    }
    group.threadCount += 1;
    group.itemCount += t.stitchedItems?.length || 0;
    if (t.latestTimestamp > group.latestTimestamp) {
      group.latestTimestamp = t.latestTimestamp;
    }
  }
  return Array.from(map.values()).sort((a, b) => b.latestTimestamp - a.latestTimestamp);
}
