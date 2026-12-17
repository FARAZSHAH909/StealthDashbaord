import { encryptSecret, decryptSecret } from "@/lib/mega/megaService";
import { getDocument, setDocument } from "@/lib/firebase/firestoreService";

const RTDB_URL = (
  process.env.FIREBASE_DATABASE_URL ||
  process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ||
  "https://stealthapp-50da2-default-rtdb.firebaseio.com"
).replace(/\/+$/, "");

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";
const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3/files";

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
];

// In-memory short-lived access token cache keyed by accountKey
const accessTokenCache = new Map();

function sanitizeAccountKey(email) {
  return String(email || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
}

async function rtdbRequest(path, firebaseIdToken = null, method = "GET", bodyObj = undefined) {
  const authQuery = firebaseIdToken ? `?auth=${encodeURIComponent(firebaseIdToken)}` : "";
  const init = { method, cache: "no-store" };
  if (bodyObj !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(bodyObj);
  }
  const res = await fetch(`${RTDB_URL}/${path}.json${authQuery}`, init);
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

export function sealPayload(obj) {
  const envelope = encryptSecret(JSON.stringify(obj));
  return Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");
}

export function unsealPayload(token, maxAgeMs = 15 * 60 * 1000) {
  try {
    if (!token || typeof token !== "string") return null;
    const rawEnvelope = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    const decoded = JSON.parse(decryptSecret(rawEnvelope));
    if (!decoded || typeof decoded !== "object") return null;
    if (decoded.ts && Date.now() - Number(decoded.ts) > maxAgeMs) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export async function getGoogleOAuthAppConfig(firebaseIdToken = null) {
  const envId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const envSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  if (envId && envSecret) {
    return { clientId: envId, clientSecret: envSecret, source: "env" };
  }

  try {
    let docData = null;
    if (firebaseIdToken) {
      const res = await rtdbRequest("admin_config/google_oauth_app", firebaseIdToken, "GET");
      if (res.ok && res.data) docData = res.data;
    }
    if (!docData) {
      docData = await getDocument("admin_config", "google_oauth_app");
    }
    if (docData?.client_id && docData?.encrypted_client_secret) {
      const clientSecret = decryptSecret(docData.encrypted_client_secret);
      if (clientSecret) {
        return {
          clientId: String(docData.client_id).trim(),
          clientSecret,
          source: "dashboard_vault",
        };
      }
    }
  } catch {}
  return null;
}

export async function saveGoogleOAuthAppConfig({ clientId, clientSecret, firebaseIdToken = null }) {
  const payload = {
    client_id: String(clientId || "").trim(),
    encrypted_client_secret: encryptSecret(String(clientSecret || "").trim()),
    updated_at: Date.now(),
  };

  let savedRtdb = false;
  if (firebaseIdToken) {
    const res = await rtdbRequest("admin_config/google_oauth_app", firebaseIdToken, "PUT", payload);
    savedRtdb = res.ok;
  }
  try {
    await setDocument("admin_config", "google_oauth_app", payload);
  } catch (err) {
    if (!savedRtdb) throw err;
  }
  return true;
}

export function buildGoogleOAuthUrl({ clientId, redirectUri, state }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeCodeForTokens({ code, clientId, clientSecret, redirectUri }) {
  const params = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
    cache: "no-store",
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error_description: text || `HTTP ${res.status}` };
  }
  if (!res.ok || data.error) {
    const detail = [data.error, data.error_description].filter(Boolean).join(" — ");
    throw new Error(detail || `Token exchange HTTP ${res.status}`);
  }
  return data;
}

export async function fetchGoogleUserProfile(accessToken) {
  const res = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok || !data?.email) {
    throw new Error("Could not fetch connected Google account email profile");
  }
  return data;
}

export async function saveConnectedGoogleAccount({
  email,
  name = "",
  picture = "",
  refreshToken,
  deviceId = "",
  scopes = "",
  connectedAt = Date.now(),
  firebaseIdToken = null,
}) {
  const accountKey = sanitizeAccountKey(email);
  if (!accountKey || !refreshToken) {
    throw new Error("Valid email and refresh token are required.");
  }

  const record = {
    account_key: accountKey,
    email: String(email).trim(),
    name: String(name || ""),
    picture: String(picture || ""),
    device_id: String(deviceId || ""),
    scopes: String(scopes || ""),
    encrypted_refresh_token: encryptSecret(refreshToken),
    connected_at: Number(connectedAt) || Date.now(),
    updated_at: Date.now(),
  };

  let savedRtdb = false;
  if (firebaseIdToken) {
    const res = await rtdbRequest(`admin_config/google_accounts/${accountKey}`, firebaseIdToken, "PUT", record);
    savedRtdb = res.ok;
  }
  try {
    await setDocument("admin_config", `google_account_${accountKey}`, record);
  } catch (err) {
    if (!savedRtdb) throw err;
  }

  accessTokenCache.delete(accountKey);
  return { accountKey, email: record.email, deviceId: record.device_id };
}

export async function listConnectedGoogleAccounts(firebaseIdToken = null) {
  const accounts = [];
  if (firebaseIdToken) {
    try {
      const res = await rtdbRequest("admin_config/google_accounts", firebaseIdToken, "GET");
      if (res.ok && res.data && typeof res.data === "object") {
        for (const [key, item] of Object.entries(res.data)) {
          if (!item || typeof item !== "object" || !item.email) continue;
          accounts.push({
            accountKey: item.account_key || key,
            email: item.email,
            name: item.name || "",
            picture: item.picture || "",
            deviceId: item.device_id || "",
            scopes: item.scopes || "",
            connectedAt: Number(item.connected_at || item.updated_at || 0),
          });
        }
      }
    } catch {}
  }
  accounts.sort((a, b) => b.connectedAt - a.connectedAt);
  return accounts;
}

export async function removeConnectedGoogleAccount(accountKey, firebaseIdToken = null) {
  const safeKey = sanitizeAccountKey(accountKey);
  if (!safeKey) return false;
  accessTokenCache.delete(safeKey);
  if (firebaseIdToken) {
    await rtdbRequest(`admin_config/google_accounts/${safeKey}`, firebaseIdToken, "DELETE");
  }
  return true;
}

export async function resolveGoogleAccessTokenForAccount(accountKey, firebaseIdToken = null) {
  const safeKey = sanitizeAccountKey(accountKey);
  if (!safeKey) throw new Error("Account key is required.");

  const cached = accessTokenCache.get(safeKey);
  if (cached && Date.now() < cached.expiresAt - 45_000) {
    return { accessToken: cached.token, email: cached.email };
  }

  const appConfig = await getGoogleOAuthAppConfig(firebaseIdToken);
  if (!appConfig) {
    throw new Error("Google OAuth Client ID and Secret are not configured.");
  }

  let accountRecord = null;
  if (firebaseIdToken) {
    const res = await rtdbRequest(`admin_config/google_accounts/${safeKey}`, firebaseIdToken, "GET");
    if (res.ok && res.data) accountRecord = res.data;
  }
  if (!accountRecord) {
    accountRecord = await getDocument("admin_config", `google_account_${safeKey}`);
  }
  if (!accountRecord?.encrypted_refresh_token) {
    throw new Error("Connected Google account refresh token not found. Please reconnect account.");
  }

  const refreshToken = decryptSecret(accountRecord.encrypted_refresh_token);
  if (!refreshToken) {
    throw new Error("Could not decrypt stored Google refresh token.");
  }

  const params = new URLSearchParams({
    client_id: appConfig.clientId,
    client_secret: appConfig.clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok || !data?.access_token) {
    throw new Error(data?.error_description || data?.error || "Failed refreshing Google access token");
  }

  accessTokenCache.set(safeKey, {
    token: data.access_token,
    email: accountRecord.email,
    expiresAt: Date.now() + (Number(data.expires_in) || 3500) * 1000,
  });

  return { accessToken: data.access_token, email: accountRecord.email };
}

function decodeBase64UrlUtf8(data) {
  if (!data) return "";
  try {
    return Buffer.from(String(data).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  } catch {
    return "";
  }
}

function stripHtmlTags(html) {
  return String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractGmailBodyAndAttachments(payload) {
  let plainText = "";
  let htmlText = "";
  const attachments = [];

  function walk(part) {
    if (!part) return;
    if (part.filename && part.body?.attachmentId) {
      attachments.push({
        filename: part.filename,
        mimeType: part.mimeType || "application/octet-stream",
        size: Number(part.body?.size) || 0,
      });
    }
    if (part.mimeType === "text/plain" && part.body?.data && !plainText) {
      plainText = decodeBase64UrlUtf8(part.body.data);
    } else if (part.mimeType === "text/html" && part.body?.data && !htmlText) {
      htmlText = decodeBase64UrlUtf8(part.body.data);
    }
    if (Array.isArray(part.parts)) {
      for (const child of part.parts) walk(child);
    }
  }

  walk(payload);
  const bodyText = (plainText || stripHtmlTags(htmlText)).trim();
  return { bodyText, attachments };
}

function mapGmailHeaders(headers = []) {
  const out = {};
  for (const h of headers) {
    if (h?.name) out[h.name.toLowerCase()] = h.value || "";
  }
  return out;
}

export async function listGmailMessages({ accessToken, query = "", pageToken = "", maxResults = 20 }) {
  const params = new URLSearchParams({
    maxResults: String(Math.min(Math.max(1, maxResults), 40)),
  });
  if (query.trim()) params.set("q", query.trim());
  if (pageToken) params.set("pageToken", pageToken);

  const listRes = await fetch(`${GMAIL_API_BASE}/messages?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const listData = await listRes.json();
  if (!listRes.ok) {
    throw new Error(listData?.error?.message || `Gmail list HTTP ${listRes.status}`);
  }

  const refs = Array.isArray(listData.messages) ? listData.messages : [];
  const details = await Promise.all(
    refs.map(async (m) => {
      try {
        const msgRes = await fetch(
          `${GMAIL_API_BASE}/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            cache: "no-store",
          }
        );
        if (!msgRes.ok) return null;
        const msg = await msgRes.json();
        const hdrs = mapGmailHeaders(msg.payload?.headers);
        return {
          id: msg.id,
          threadId: msg.threadId,
          from: hdrs.from || "(Unknown Sender)",
          to: hdrs.to || "",
          subject: hdrs.subject || "(No Subject)",
          date: hdrs.date || "",
          internalDate: Number(msg.internalDate) || 0,
          snippet: msg.snippet || "",
          labelIds: msg.labelIds || [],
          unread: Array.isArray(msg.labelIds) && msg.labelIds.includes("UNREAD"),
        };
      } catch {
        return null;
      }
    })
  );

  return {
    messages: details.filter(Boolean),
    nextPageToken: listData.nextPageToken || "",
    resultSizeEstimate: Number(listData.resultSizeEstimate) || 0,
  };
}

export async function getGmailMessageDetail({ accessToken, messageId }) {
  const res = await fetch(`${GMAIL_API_BASE}/messages/${encodeURIComponent(messageId)}?format=full`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const msg = await res.json();
  if (!res.ok) {
    throw new Error(msg?.error?.message || `Gmail detail HTTP ${res.status}`);
  }
  const hdrs = mapGmailHeaders(msg.payload?.headers);
  const { bodyText, attachments } = extractGmailBodyAndAttachments(msg.payload);
  return {
    id: msg.id,
    threadId: msg.threadId,
    from: hdrs.from || "(Unknown Sender)",
    to: hdrs.to || "",
    subject: hdrs.subject || "(No Subject)",
    date: hdrs.date || "",
    internalDate: Number(msg.internalDate) || 0,
    snippet: msg.snippet || "",
    bodyText: bodyText || msg.snippet || "",
    attachments,
  };
}

export async function listGoogleDriveFiles({
  accessToken,
  query = "",
  category = "all",
  pageToken = "",
  pageSize = 30,
}) {
  const clauses = ["trashed = false"];
  if (query.trim()) {
    const escaped = query.trim().replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    clauses.push(`name contains '${escaped}'`);
  }
  if (category === "folders") {
    clauses.push("mimeType = 'application/vnd.google-apps.folder'");
  } else if (category === "images") {
    clauses.push("mimeType contains 'image/'");
  } else if (category === "videos") {
    clauses.push("mimeType contains 'video/'");
  } else if (category === "audio") {
    clauses.push("mimeType contains 'audio/'");
  } else if (category === "documents") {
    clauses.push(
      "(mimeType contains 'pdf' or mimeType contains 'document' or mimeType contains 'spreadsheet' or mimeType contains 'presentation' or mimeType contains 'text/' or mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/vnd.google-apps.spreadsheet')"
    );
  }

  const params = new URLSearchParams({
    q: clauses.join(" and "),
    pageSize: String(Math.min(Math.max(1, pageSize), 60)),
    orderBy: "folder,modifiedTime desc",
    fields:
      "nextPageToken,files(id,name,mimeType,size,modifiedTime,createdTime,webViewLink,iconLink,thumbnailLink,parents)",
  });
  if (pageToken) params.set("pageToken", pageToken);

  const res = await fetch(`${DRIVE_API_BASE}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Google Drive list HTTP ${res.status}`);
  }
  return {
    files: Array.isArray(data.files) ? data.files : [],
    nextPageToken: data.nextPageToken || "",
  };
}
