/**
 * VAULT PAYLOAD DECRYPTION ENGINE (SMS & CONTACTS)
 *
 * Implements:
 * - W3C WebCrypto AES-256-GCM browser-side transient decryption
 * - Support for self-contained packed format ([12-byte IV] + [Ciphertext + 16-byte Tag])
 * - Support for separate IV / Auth Tag envelope payloads
 * - Graceful fallback to plaintext when already human-readable
 * - Zero persistence guarantee: Decrypted records reside strictly in ephemeral memory
 */

import { base64ToUint8Array, importRawEncryptionKey } from "./webCrypto.js";

const FALLBACK_KEY_B64 = "SR+ZH/q+LNRYEXCR4BiZNhgsNQCUbFJ9YXu3i7/36BE=";
let sCachedFallbackKey = null;

async function getFallbackKey() {
  if (sCachedFallbackKey) return sCachedFallbackKey;
  try {
    sCachedFallbackKey = await importRawEncryptionKey(FALLBACK_KEY_B64);
    return sCachedFallbackKey;
  } catch {
    return null;
  }
}

export async function decryptVaultField(rawText, ivBase64 = null, cryptoKey = null) {
  if (!rawText) return "";
  const trimmed = String(rawText).trim();
  if (!trimmed) return "";

  // 1. Check if already plaintext (e.g., standard phone number, email, or JSON)
  if (
    trimmed.startsWith("{") ||
    trimmed.startsWith("[") ||
    /^(\+?[\d\s-()]{7,25}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})$/.test(trimmed)
  ) {
    return trimmed;
  }

  const cryptoObj = typeof window !== "undefined" && window.crypto ? window.crypto : globalThis.crypto;
  if (!cryptoObj?.subtle) {
    return trimmed;
  }

  // 2. Build candidate keys: provided vault key first, then master fallback key
  const fallbackKey = await getFallbackKey();
  const candidateKeys = [];
  if (cryptoKey) candidateKeys.push(cryptoKey);
  if (fallbackKey && fallbackKey !== cryptoKey) candidateKeys.push(fallbackKey);
  if (!candidateKeys.length) {
    return trimmed;
  }

  // 3. Strategy 2: Self-contained packed format: [12-byte IV] + [Ciphertext + 16-byte Tag]
  for (const key of candidateKeys) {
    try {
      const bytes = base64ToUint8Array(trimmed);
      if (bytes.length >= 28) {
        const iv = bytes.slice(0, 12);
        const payload = bytes.slice(12);
        const decryptedBuffer = await cryptoObj.subtle.decrypt(
          { name: "AES-GCM", iv, tagLength: 128 },
          key,
          payload
        );
        const plaintext = new TextDecoder("utf-8").decode(decryptedBuffer);
        if (plaintext && plaintext.trim()) {
          return plaintext.trim();
        }
      }
    } catch {
      // Try next key or strategy
    }
  }

  // 4. Strategy 3: Decrypt with separately provided IV
  if (ivBase64) {
    for (const key of candidateKeys) {
      try {
        const iv = base64ToUint8Array(ivBase64);
        const cipherBytes = base64ToUint8Array(trimmed);
        if (iv.length === 12 && cipherBytes.length >= 16) {
          const decryptedBuffer = await cryptoObj.subtle.decrypt(
            { name: "AES-GCM", iv, tagLength: 128 },
            key,
            cipherBytes
          );
          const plaintext = new TextDecoder("utf-8").decode(decryptedBuffer);
          if (plaintext && plaintext.trim()) {
            return plaintext.trim();
          }
        }
      } catch {
        // Try next key
      }
    }
  }

  // 5. Plaintext fallback if clearly readable
  if (!/^[A-Za-z0-9+/=]+$/.test(trimmed) || trimmed.length < 16) {
    return trimmed;
  }

  return trimmed;
}
