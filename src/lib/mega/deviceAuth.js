import crypto from "crypto";

const MASTER_AES_KEY_BASE64 =
  process.env.MASTER_AES_KEY_BASE64 || "SR+ZH/q+LNRYEXCR4BiZNhgsNQCUbFJ9YXu3i7/36BE=";
const MAX_CLOCK_SKEW_MS = 10 * 60 * 1000;

export function verifyDeviceUploadAuth(request) {
  const deviceId = request.headers.get("x-stealth-device-id") || "";
  const tsRaw = request.headers.get("x-stealth-timestamp") || "";
  const providedSig = (request.headers.get("x-stealth-device-auth") || "").toLowerCase();

  if (!deviceId || !tsRaw || !providedSig) {
    return { valid: false, error: "Missing device authentication headers" };
  }

  const ts = Number(tsRaw);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_CLOCK_SKEW_MS) {
    return { valid: false, error: "Expired device request timestamp" };
  }

  const expected = crypto
    .createHash("sha256")
    .update(`${deviceId}:${tsRaw}:${MASTER_AES_KEY_BASE64}`, "utf8")
    .digest("hex")
    .toLowerCase();

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, error: "Invalid device authentication signature" };
  }

  return { valid: true, deviceId };
}
