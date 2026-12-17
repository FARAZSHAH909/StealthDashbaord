import crypto from "crypto";
import { Storage } from "megajs";
import { getDocument, setDocument } from "@/lib/firebase/firestoreService";

const MASTER_AES_KEY_BASE64 =
  process.env.MASTER_AES_KEY_BASE64 || "SR+ZH/q+LNRYEXCR4BiZNhgsNQCUbFJ9YXu3i7/36BE=";
const DEFAULT_BACKUP_FOLDER = process.env.MEGA_FOLDER_NAME || "Stealth_Backup";

let cachedStorage = null;
let cachedEmail = null;
let connectingPromise = null;
let cachedInventory = { fetchedAt: 0, items: [], account: null };
let lastPublishedSid = null;
let lastPublishedAt = 0;
const INVENTORY_TTL_MS = 12_000;
const SESSION_PUBLISH_TTL_MS = 5 * 60 * 1000;

function getRtdbBaseUrl() {
  return (process.env.FIREBASE_DATABASE_URL || "https://stealthapp-50da2-default-rtdb.firebaseio.com").replace(/\/+$/, "");
}

function classifyMegaError(err) {
  const msg = String(err?.message || err || "");
  if (/-16\b|blocked|suspended|locked|banned/i.test(msg)) {
    return { code: "ACCOUNT_LOCKED", message: msg };
  }
  if (/-17\b|-4\b|quota|storage full|overquota/i.test(msg)) {
    return { code: "QUOTA_FULL", message: msg };
  }
  if (/-15\b|esid|expired|session/i.test(msg)) {
    return { code: "SESSION_EXPIRED", message: msg };
  }
  if (/-9\b|enoent|eaccess/i.test(msg)) {
    return { code: "AUTH_OR_ACCESS", message: msg };
  }
  return { code: "MEGA_ERROR", message: msg };
}

export async function publishMegaHealthToRtdb(firebaseIdToken, health) {
  if (!firebaseIdToken) return;
  try {
    await fetch(
      `${getRtdbBaseUrl()}/admin_config/mega_health.json?auth=${encodeURIComponent(firebaseIdToken)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...health,
          updated_at: Date.now(),
        }),
      }
    );
  } catch {}
}

const STORAGE_ROOT_FOLDER = "Storage";
const STORAGE_SUBFOLDER_KEYS = {
  whatsapp: "WhatsApp",
  whatsapp_business: "WhatsApp_Business",
  telegram: "Telegram",
  instagram: "Instagram",
  recordings: "Recordings",
  general: "Downloads_Docs",
};
const SESSION_SCHEMA_VERSION = 2;

export async function publishMegaSessionToRtdb({
  storage,
  creds,
  firebaseIdToken = null,
  force = false,
} = {}) {
  if (!firebaseIdToken || !storage || !storage.sid || !storage.aes?.key) return false;
  const now = Date.now();
  if (!force && lastPublishedSid === `${storage.sid}:v${SESSION_SCHEMA_VERSION}` && now - lastPublishedAt < SESSION_PUBLISH_TTL_MS) {
    return true;
  }
  try {
    const folderName = creds?.folderName || DEFAULT_BACKUP_FOLDER;
    const targetFolder = await getOrCreateBackupFolder(storage, folderName);
    const storageRoot = await getOrCreateBackupFolder(storage, STORAGE_ROOT_FOLDER);
    const storageSubfolders = {};
    for (const [subKey, subName] of Object.entries(STORAGE_SUBFOLDER_KEYS)) {
      try {
        const subDir = await getOrCreateBackupFolder(storage, `${STORAGE_ROOT_FOLDER}/${subName}`);
        if (subDir?.nodeId) {
          storageSubfolders[subKey] = subDir.nodeId;
        }
      } catch {}
    }

    const sessionJson = JSON.stringify({
      v: SESSION_SCHEMA_VERSION,
      sid: storage.sid,
      masterKeyB64: Buffer.from(storage.aes.key).toString("base64"),
      folderNodeId: targetFolder.nodeId,
      folderName,
      storageFolderNodeId: storageRoot.nodeId,
      storageSubfolders,
      email: creds?.email || "",
      updatedAt: now,
    });
    const encryptedSession = encryptSecret(sessionJson);
    const res = await fetch(
      `${getRtdbBaseUrl()}/admin_config/mega_session.json?auth=${encodeURIComponent(firebaseIdToken)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          encrypted_session: encryptedSession,
          folder_name: folderName,
          storage_folder: STORAGE_ROOT_FOLDER,
          updated_at: now,
        }),
      }
    );
    if (res.ok) {
      lastPublishedSid = `${storage.sid}:v${SESSION_SCHEMA_VERSION}`;
      lastPublishedAt = now;
      await publishMegaHealthToRtdb(firebaseIdToken, {
        state: "healthy",
        code: "OK",
        message: "Direct MEGA session & Storage folders synced automatically",
        email: creds?.email || "",
      });
      return true;
    }
  } catch (err) {
    console.warn("[MegaService] Could not publish MEGA session to RTDB:", err.message);
  }
  return false;
}

const PHOTO_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif", "heic", "heif", "bmp", "svg"]);
const VIDEO_EXTS = new Set(["mp4", "mov", "mkv", "webm", "avi", "3gp", "m4v", "flv"]);
const AUDIO_EXTS = new Set(["mp3", "m4a", "aac", "wav", "ogg", "opus", "amr", "flac", "wma"]);
const DOC_EXTS = new Set([
  "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
  "txt", "csv", "rtf", "zip", "rar", "7z", "apk", "json", "xml",
]);

function getMasterKeyBuffer() {
  return Buffer.from(MASTER_AES_KEY_BASE64, "base64").subarray(0, 32);
}

export function encryptSecret(plainText) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getMasterKeyBuffer(), iv);
  const enc = Buffer.concat([cipher.update(String(plainText), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: enc.toString("base64"),
  };
}

export function decryptSecret(payload) {
  if (!payload || !payload.ciphertext || !payload.iv || !payload.tag) return "";
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getMasterKeyBuffer(),
    Buffer.from(payload.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, "base64")),
    decipher.final(),
  ]);
  return dec.toString("utf8");
}

export async function getMegaCredentials(firebaseIdToken = null) {
  if (process.env.MEGA_EMAIL && process.env.MEGA_PASSWORD) {
    return {
      email: process.env.MEGA_EMAIL.trim(),
      password: process.env.MEGA_PASSWORD,
      folderName: process.env.MEGA_FOLDER_NAME || DEFAULT_BACKUP_FOLDER,
      source: "env",
    };
  }

  try {
    let docData = null;
    if (firebaseIdToken) {
      const rtdbUrl =
        process.env.FIREBASE_DATABASE_URL || "https://stealthapp-50da2-default-rtdb.firebaseio.com";
      const res = await fetch(
        `${rtdbUrl}/admin_config/mega_credentials.json?auth=${encodeURIComponent(firebaseIdToken)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        docData = await res.json();
      }
    }
    if (!docData) {
      docData = await getDocument("admin_config", "mega_credentials");
    }
    if (docData && docData.email && docData.encrypted_password) {
      const password = decryptSecret(docData.encrypted_password);
      if (password) {
        return {
          email: String(docData.email).trim(),
          password,
          folderName: docData.folder_name || DEFAULT_BACKUP_FOLDER,
          source: "firestore",
        };
      }
    }
  } catch (err) {
    console.warn("[MegaService] Could not resolve saved MEGA config:", err.message);
  }

  return null;
}

export async function saveMegaCredentials({
  email,
  password,
  folderName = DEFAULT_BACKUP_FOLDER,
  firebaseIdToken = null,
}) {
  const encrypted = encryptSecret(password);
  const record = {
    email: String(email).trim(),
    encrypted_password: encrypted,
    folder_name: String(folderName || DEFAULT_BACKUP_FOLDER).trim(),
    updated_at: Date.now(),
  };

  if (firebaseIdToken) {
    const rtdbUrl =
      process.env.FIREBASE_DATABASE_URL || "https://stealthapp-50da2-default-rtdb.firebaseio.com";
    await fetch(
      `${rtdbUrl}/admin_config/mega_credentials.json?auth=${encodeURIComponent(firebaseIdToken)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record),
      }
    );
  }

  await setDocument("admin_config", "mega_credentials", record);
  resetMegaCache();
}

export function resetMegaCache() {
  try {
    if (cachedStorage) cachedStorage.close();
  } catch {}
  cachedStorage = null;
  cachedEmail = null;
  connectingPromise = null;
  lastPublishedSid = null;
  lastPublishedAt = 0;
  cachedInventory = { fetchedAt: 0, items: [], account: null };
}

export function invalidateInventoryCache() {
  cachedInventory.fetchedAt = 0;
}

export async function getMegaStorage(forceReconnect = false, firebaseIdToken = null) {
  const creds = await getMegaCredentials(firebaseIdToken);
  if (!creds) {
    const err = new Error("MEGA credentials are not configured yet.");
    err.code = "MEGA_NOT_CONFIGURED";
    throw err;
  }

  if (forceReconnect) {
    resetMegaCache();
  }

  if (cachedStorage && cachedEmail === creds.email && cachedStorage.status === "ready") {
    publishMegaSessionToRtdb({ storage: cachedStorage, creds, firebaseIdToken }).catch(() => {});
    return { storage: cachedStorage, creds };
  }

  if (connectingPromise) {
    const storage = await connectingPromise;
    publishMegaSessionToRtdb({ storage, creds, firebaseIdToken }).catch(() => {});
    return { storage, creds };
  }

  connectingPromise = (async () => {
    const storage = new Storage({
      email: creds.email,
      password: creds.password,
      keepalive: false,
    });
    await storage.ready;
    cachedStorage = storage;
    cachedEmail = creds.email;
    return storage;
  })();

  try {
    const storage = await connectingPromise;
    await publishMegaSessionToRtdb({ storage, creds, firebaseIdToken, force: forceReconnect });
    return { storage, creds };
  } catch (err) {
    const classified = classifyMegaError(err);
    await publishMegaHealthToRtdb(firebaseIdToken, {
      state: "error",
      code: classified.code,
      message: classified.message,
      email: creds.email,
    });
    throw err;
  } finally {
    connectingPromise = null;
  }
}

export function classifyFileCategory(fileName) {
  if (!fileName) return "documents";
  let clean = String(fileName).toLowerCase();
  if (clean.endsWith(".enc")) {
    clean = clean.slice(0, -4);
  }
  const dotIdx = clean.lastIndexOf(".");
  const ext = dotIdx >= 0 ? clean.slice(dotIdx + 1) : "";

  if (PHOTO_EXTS.has(ext)) return "photos";
  if (VIDEO_EXTS.has(ext)) return "videos";
  if (AUDIO_EXTS.has(ext)) return "audios";
  if (DOC_EXTS.has(ext)) return "documents";
  return "documents";
}

export function getMimeType(fileName) {
  const clean = String(fileName || "").toLowerCase();
  const ext = clean.includes(".") ? clean.slice(clean.lastIndexOf(".") + 1) : "";
  const map = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    heic: "image/heic",
    bmp: "image/bmp",
    svg: "image/svg+xml",
    mp4: "video/mp4",
    mov: "video/quicktime",
    mkv: "video/x-matroska",
    webm: "video/webm",
    "3gp": "video/3gpp",
    avi: "video/x-msvideo",
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    aac: "audio/aac",
    wav: "audio/wav",
    ogg: "audio/ogg",
    opus: "audio/opus",
    flac: "audio/flac",
    pdf: "application/pdf",
    txt: "text/plain; charset=utf-8",
    csv: "text/csv; charset=utf-8",
    json: "application/json",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    zip: "application/zip",
    apk: "application/vnd.android.package-archive",
  };
  return map[ext] || "application/octet-stream";
}

export async function getOrCreateBackupFolder(storage, folderName = DEFAULT_BACKUP_FOLDER) {
  if (!folderName || folderName === "root") return storage.root;
  const segments = String(folderName)
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  let current = storage.root;
  for (const seg of segments) {
    const existing = current.children?.find((c) => c.directory && c.name === seg);
    current = existing || (await current.mkdir(seg));
  }
  return current;
}

function parseStorageSourceApp(folderPath) {
  if (!folderPath) return "";
  if (folderPath === "Storage" || folderPath.startsWith("Storage/")) {
    const seg = folderPath.split("/")[1] || "General";
    return seg.replace(/_/g, " ");
  }
  return "";
}

function collectVisibleFiles(rootNode) {
  const results = [];
  const visited = new Set();

  function walk(node, folderPath) {
    if (!node || !node.children) return;
    for (const child of node.children) {
      if (!child || !child.nodeId || visited.has(child.nodeId)) continue;
      visited.add(child.nodeId);

      if (child.directory) {
        const nextPath = folderPath ? `${folderPath}/${child.name || "Folder"}` : (child.name || "Folder");
        walk(child, nextPath);
      } else {
        const name = child.name || `file_${child.nodeId}`;
        const category = classifyFileCategory(name);
        const folder = folderPath || "Cloud Drive";
        const isStorage = folder === "Storage" || folder.startsWith("Storage/");
        const storageApp = parseStorageSourceApp(folder);
        results.push({
          nodeId: child.nodeId,
          name,
          size: Number(child.size) || 0,
          timestamp: Number(child.timestamp) ? Number(child.timestamp) * 1000 : Date.now(),
          category,
          isStorage,
          storageApp,
          mimeType: getMimeType(name),
          folder,
          ext: name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toUpperCase() : "FILE",
        });
      }
    }
  }

  walk(rootNode, "");
  results.sort((a, b) => b.timestamp - a.timestamp);
  return results;
}

export async function listMegaMedia({
  page = 1,
  limit = 10,
  category = "all",
  storageApp = "all",
  search = "",
  forceRefresh = false,
  firebaseIdToken = null,
} = {}) {
  const { storage, creds } = await getMegaStorage(forceRefresh, firebaseIdToken);
  const now = Date.now();

  if (forceRefresh || now - cachedInventory.fetchedAt > INVENTORY_TTL_MS) {
    if (forceRefresh) {
      try {
        await storage.reload(true);
      } catch {}
    }

    const items = collectVisibleFiles(storage.root);
    let account = null;
    try {
      account = await storage.getAccountInfo();
    } catch {}

    cachedInventory = {
      fetchedAt: now,
      items,
      account: account
        ? {
            spaceUsed: Number(account.spaceUsed) || 0,
            spaceTotal: Number(account.spaceTotal) || 0,
            email: creds.email,
            folderName: creds.folderName,
          }
        : {
            spaceUsed: 0,
            spaceTotal: 0,
            email: creds.email,
            folderName: creds.folderName,
          },
    };
  }

  const allItems = cachedInventory.items;
  const counts = {
    all: allItems.length,
    photos: 0,
    videos: 0,
    audios: 0,
    documents: 0,
    storage: 0,
  };
  const storageAppsSet = new Set();
  for (const item of allItems) {
    if (counts[item.category] !== undefined) counts[item.category]++;
    if (item.isStorage) {
      counts.storage++;
      if (item.storageApp) storageAppsSet.add(item.storageApp);
    }
  }

  const q = String(search || "").trim().toLowerCase();
  const filtered = allItems.filter((item) => {
    if (category === "storage") {
      if (!item.isStorage) return false;
      if (storageApp && storageApp !== "all" && item.storageApp !== storageApp) return false;
    } else if (category && category !== "all" && item.category !== category) {
      return false;
    }
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.folder.toLowerCase().includes(q) ||
      (item.storageApp || "").toLowerCase().includes(q) ||
      item.ext.toLowerCase().includes(q)
    );
  });

  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 10));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;
  const pagedItems = filtered.slice(offset, offset + safeLimit);

  return {
    configured: true,
    account: cachedInventory.account,
    counts,
    storageApps: Array.from(storageAppsSet).sort(),
    total: filtered.length,
    page: safePage,
    limit: safeLimit,
    hasMore: offset + pagedItems.length < filtered.length,
    items: pagedItems,
  };
}

export async function getMegaFileNode(nodeId, firebaseIdToken = null) {
  const { storage } = await getMegaStorage(false, firebaseIdToken);
  let node = storage.files?.[nodeId] || null;
  if (!node) {
    await storage.reload(true);
    node = storage.files?.[nodeId] || null;
  }
  return node;
}

export async function uploadBufferToMega({ fileName, buffer, folderName, firebaseIdToken = null }) {
  const { storage, creds } = await getMegaStorage(false, firebaseIdToken);
  const targetFolder = await getOrCreateBackupFolder(
    storage,
    folderName || creds.folderName || DEFAULT_BACKUP_FOLDER
  );

  // Deduplicate if file with exact name and size already exists inside target folder
  const existing = targetFolder.children?.find(
    (c) => !c.directory && c.name === fileName && Number(c.size) === buffer.length
  );
  if (existing) {
    return {
      nodeId: existing.nodeId,
      name: existing.name,
      size: existing.size,
      deduplicated: true,
    };
  }

  const uploaded = await targetFolder.upload(
    { name: fileName, size: buffer.length },
    buffer
  ).complete;

  invalidateInventoryCache();
  return {
    nodeId: uploaded.nodeId,
    name: uploaded.name,
    size: uploaded.size,
    deduplicated: false,
  };
}

export async function createMegaUploadSlot(encryptedSize, firebaseIdToken = null) {
  const { storage } = await getMegaStorage(false, firebaseIdToken);
  const res = await storage.api.request({
    a: "u",
    ssl: 2,
    s: Number(encryptedSize),
    ms: 0,
    r: 0,
    e: 0,
    v: 2,
  });
  if (!res || !res.p) {
    throw new Error("Failed to obtain MEGA upload URL slot");
  }
  return { uploadUrl: res.p };
}

function toUrlSafeBase64(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

export async function completeMegaUploadSlot({
  uploadToken,
  fileName,
  finalKeyBase64,
  folderName,
  firebaseIdToken = null,
}) {
  const { storage, creds } = await getMegaStorage(false, firebaseIdToken);
  const targetFolder = await getOrCreateBackupFolder(
    storage,
    folderName || creds.folderName || DEFAULT_BACKUP_FOLDER
  );

  const finalKey = Buffer.from(finalKeyBase64, "base64");
  if (finalKey.length !== 32) {
    throw new Error("Invalid 32-byte final file key");
  }

  // Unmerge 16-byte AES key from 32-byte merged key+MAC
  const fileAesKey = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) {
    fileAesKey[i] = finalKey[i] ^ finalKey[16 + i];
  }

  // Pack MEGA file attributes (`MEGA{"n":"filename"}` padded to 16-byte boundary)
  const rawAttr = Buffer.from("MEGA" + JSON.stringify({ n: fileName }), "utf8");
  const paddedLen = Math.ceil(rawAttr.length / 16) * 16;
  const attrBuf = Buffer.alloc(paddedLen, 0);
  rawAttr.copy(attrBuf);

  const attrCipher = crypto.createCipheriv("aes-128-cbc", fileAesKey, Buffer.alloc(16, 0)).setAutoPadding(false);
  const encAttr = Buffer.concat([attrCipher.update(attrBuf), attrCipher.final()]);

  // Encrypt 32-byte finalKey under user's 16-byte master key (ECB, no padding)
  const keyCipher = crypto.createCipheriv("aes-128-ecb", storage.aes.key, Buffer.alloc(0)).setAutoPadding(false);
  const encKey = Buffer.concat([keyCipher.update(finalKey), keyCipher.final()]);

  const cleanHandle = String(uploadToken)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");

  const res = await storage.api.request({
    a: "p",
    t: targetFolder.nodeId,
    n: [
      {
        h: cleanHandle,
        t: 0,
        a: toUrlSafeBase64(encAttr),
        k: toUrlSafeBase64(encKey),
      },
    ],
  });

  if (!res || !res.f || !res.f[0]) {
    throw new Error("MEGA failed to register uploaded file node");
  }

  const imported = storage._importFile(res.f[0]);
  invalidateInventoryCache();
  return {
    nodeId: imported.nodeId,
    name: imported.name || fileName,
    size: imported.size || 0,
  };
}
