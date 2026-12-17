"use client";

import React, { useState, useEffect, useCallback } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { auth, database } from "@/lib/firebase/client";
import { onAuthStateChanged } from "firebase/auth";
import { ref, onValue } from "firebase/database";
import { HARDENED_ROUTES } from "@/lib/security/routesConfig";
import { formatFileSize, formatTimeAgo } from "@/lib/utils/formatters";
import {
  Mail,
  HardDrive,
  Settings,
  RefreshCw,
  Search,
  ExternalLink,
  Download,
  Folder,
  Image as ImageIcon,
  Film,
  Music,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  Smartphone,
  Copy,
  Paperclip,
  X,
  Link2,
} from "lucide-react";

async function safeJson(res) {
  try {
    const txt = await res.text();
    return txt && txt.trim() ? JSON.parse(txt) : null;
  } catch {
    return null;
  }
}

export default function GoogleWorkspacePage() {
  const [configured, setConfigured] = useState(false);
  const [configSource, setConfigSource] = useState("none");
  const [clientIdPreview, setClientIdPreview] = useState("");
  const [accounts, setAccounts] = useState([]);
  const [selectedAccountKey, setSelectedAccountKey] = useState("");
  const [devices, setDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");

  const [activeTab, setActiveTab] = useState("gmail"); // gmail | drive
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [statusBanner, setStatusBanner] = useState(null);
  const [errorBanner, setErrorBanner] = useState("");

  // OAuth App Config Modal
  const [setupOpen, setSetupOpen] = useState(false);
  const [clientIdInput, setClientIdInput] = useState("");
  const [clientSecretInput, setClientSecretInput] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [copiedAuthLink, setCopiedAuthLink] = useState(false);

  // Gmail State
  const [gmailQuery, setGmailQuery] = useState("");
  const [gmailMessages, setGmailMessages] = useState([]);
  const [gmailNextToken, setGmailNextToken] = useState("");
  const [gmailLoading, setGmailLoading] = useState(false);
  const [openMessage, setOpenMessage] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Drive State
  const [driveQuery, setDriveQuery] = useState("");
  const [driveCategory, setDriveCategory] = useState("all");
  const [driveFiles, setDriveFiles] = useState([]);
  const [driveNextToken, setDriveNextToken] = useState("");
  const [driveLoading, setDriveLoading] = useState(false);

  const callbackUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/google/callback`
      : "https://echodesk-gamma.vercel.app/api/google/callback";

  const getAuthHeaders = useCallback(async () => {
    const headers = { "Content-Type": "application/json" };
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : "";
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {}
    return headers;
  }, []);

  const loadConfig = useCallback(async () => {
    setLoadingConfig(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/google/config", { headers, cache: "no-store" });
      const data = await safeJson(res);
      if (res.ok && data) {
        setConfigured(Boolean(data.configured));
        setConfigSource(data.source || "none");
        setClientIdPreview(data.clientIdPreview || "");
        if (data.clientId) setClientIdInput((prev) => prev || data.clientId);
        const list = Array.isArray(data.accounts) ? data.accounts : [];
        setAccounts(list);
        setSelectedAccountKey((prev) =>
          prev && list.some((a) => a.accountKey === prev)
            ? prev
            : list[0]?.accountKey || ""
        );
      }
    } catch (err) {
      setErrorBanner(err.message || "Failed loading Google OAuth status");
    } finally {
      setLoadingConfig(false);
    }
  }, [getAuthHeaders]);

  // Handle OAuth callback query parameters (?finalize= or ?oauth_error=)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const finalize = url.searchParams.get("finalize");
    const oauthError = url.searchParams.get("oauth_error");
    const connectedEmail = url.searchParams.get("connected_email");

    if (oauthError) {
      setErrorBanner("Google OAuth failed: " + oauthError);
      window.history.replaceState({}, "", HARDENED_ROUTES.GOOGLE_WORKSPACE);
      return;
    }

    if (finalize) {
      const runFinalize = async () => {
        try {
          const headers = await getAuthHeaders();
          const res = await fetch("/api/google/config", {
            method: "POST",
            headers,
            body: JSON.stringify({ action: "finalize_oauth", finalizeToken: finalize }),
          });
          const data = await safeJson(res);
          if (!res.ok) {
            throw new Error(data?.error || "Could not finalize Google account connection");
          }
          setStatusBanner(
            `Connected ${data?.account?.email || connectedEmail || "Google account"} for Gmail & Drive.`
          );
          if (data?.account?.accountKey) {
            setSelectedAccountKey(data.account.accountKey);
          }
          window.history.replaceState({}, "", HARDENED_ROUTES.GOOGLE_WORKSPACE);
          await loadConfig();
        } catch (err) {
          setErrorBanner(err.message);
        }
      };

      if (auth.currentUser) {
        runFinalize();
      } else {
        const unsub = onAuthStateChanged(auth, (u) => {
          if (u) {
            unsub();
            runFinalize();
          }
        });
      }
    }
  }, [getAuthHeaders, loadConfig]);

  // Load config on mount and auth ready
  useEffect(() => {
    loadConfig();
    const unsub = onAuthStateChanged(auth, () => {
      loadConfig();
    });
    return () => unsub();
  }, [loadConfig]);

  // Load fleet devices for optional device linking / mobile OAuth link push
  useEffect(() => {
    const unsub = onValue(
      ref(database, "device_locations"),
      (snap) => {
        const val = snap.val() || {};
        const list = Object.entries(val).map(([id, data]) => ({
          deviceId: id,
          deviceModel: data?.current?.device_model || "Android Device",
        }));
        setDevices(list);
        setSelectedDeviceId((prev) => prev || list[0]?.deviceId || "");
      },
      () => {}
    );
    return () => unsub();
  }, []);

  const fetchGmail = useCallback(
    async (pageToken = "", append = false) => {
      if (!selectedAccountKey) return;
      setGmailLoading(true);
      setErrorBanner("");
      try {
        const headers = await getAuthHeaders();
        const params = new URLSearchParams({ accountKey: selectedAccountKey, limit: "20" });
        if (gmailQuery.trim()) params.set("q", gmailQuery.trim());
        if (pageToken) params.set("pageToken", pageToken);
        const res = await fetch(`/api/google/gmail?${params.toString()}`, {
          headers,
          cache: "no-store",
        });
        const data = await safeJson(res);
        if (!res.ok) throw new Error(data?.error || "Failed loading Gmail messages");
        setGmailMessages((prev) =>
          append ? [...prev, ...(data?.messages || [])] : data?.messages || []
        );
        setGmailNextToken(data?.nextPageToken || "");
      } catch (err) {
        setErrorBanner(err.message);
      } finally {
        setGmailLoading(false);
      }
    },
    [selectedAccountKey, gmailQuery, getAuthHeaders]
  );

  const fetchDrive = useCallback(
    async (pageToken = "", append = false) => {
      if (!selectedAccountKey) return;
      setDriveLoading(true);
      setErrorBanner("");
      try {
        const headers = await getAuthHeaders();
        const params = new URLSearchParams({
          accountKey: selectedAccountKey,
          category: driveCategory,
          limit: "30",
        });
        if (driveQuery.trim()) params.set("q", driveQuery.trim());
        if (pageToken) params.set("pageToken", pageToken);
        const res = await fetch(`/api/google/drive?${params.toString()}`, {
          headers,
          cache: "no-store",
        });
        const data = await safeJson(res);
        if (!res.ok) throw new Error(data?.error || "Failed loading Google Drive files");
        setDriveFiles((prev) => (append ? [...prev, ...(data?.files || [])] : data?.files || []));
        setDriveNextToken(data?.nextPageToken || "");
      } catch (err) {
        setErrorBanner(err.message);
      } finally {
        setDriveLoading(false);
      }
    },
    [selectedAccountKey, driveCategory, driveQuery, getAuthHeaders]
  );

  useEffect(() => {
    if (!selectedAccountKey) return;
    if (activeTab === "gmail") fetchGmail("", false);
    else fetchDrive("", false);
  }, [selectedAccountKey, activeTab, driveCategory, fetchGmail, fetchDrive]);

  const handleSaveOAuthApp = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    setErrorBanner("");
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/google/config", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "save_app",
          clientId: clientIdInput.trim(),
          clientSecret: clientSecretInput.trim(),
        }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data?.error || "Could not save Google OAuth config");
      setConfigured(true);
      setClientSecretInput("");
      setSetupOpen(false);
      setStatusBanner("Google OAuth Client ID & Secret encrypted and saved cleanly.");
      await loadConfig();
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleStartOAuth = async (mode = "dashboard") => {
    setErrorBanner("");
    setStatusBanner(null);
    const pushToDevice = mode === "phone";
    const copyOnly = mode === "copy";
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/google/auth-url", {
        method: "POST",
        headers,
        body: JSON.stringify({
          deviceId: selectedDeviceId || "",
          pushToDevice,
          copyMode: copyOnly,
        }),
      });
      const data = await safeJson(res);
      if (!res.ok || !data?.authUrl) {
        throw new Error(data?.error || "Could not create Google OAuth link");
      }
      if (copyOnly) {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(data.authUrl);
        }
        setCopiedAuthLink(true);
        setTimeout(() => setCopiedAuthLink(false), 2500);
        setStatusBanner("Google OAuth authorization link copied to clipboard.");
      } else if (pushToDevice) {
        setStatusBanner(
          "Google OAuth authorization notification sent to selected device browser."
        );
      } else {
        window.location.href = data.authUrl;
      }
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleDisconnectAccount = async (accountKey) => {
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/google/config?accountKey=${encodeURIComponent(accountKey)}`, {
        method: "DELETE",
        headers,
      });
      setGmailMessages([]);
      setDriveFiles([]);
      setStatusBanner("Google account disconnected from Dashboard.");
      await loadConfig();
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleOpenEmailDetail = async (msgId) => {
    setLoadingDetail(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/google/gmail?accountKey=${encodeURIComponent(selectedAccountKey)}&messageId=${encodeURIComponent(msgId)}`,
        { headers, cache: "no-store" }
      );
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data?.error || "Failed loading email body");
      setOpenMessage(data?.message || null);
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleDownloadDriveFile = async (file) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/google/drive-file/${encodeURIComponent(file.id)}?accountKey=${encodeURIComponent(selectedAccountKey)}&download=1`,
        { headers }
      );
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name || "drive-file";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const renderDriveIcon = (mime = "") => {
    if (mime === "application/vnd.google-apps.folder")
      return <Folder className="w-4 h-4 text-amber-400" />;
    if (mime.startsWith("image/")) return <ImageIcon className="w-4 h-4 text-cyan-400" />;
    if (mime.startsWith("video/")) return <Film className="w-4 h-4 text-purple-400" />;
    if (mime.startsWith("audio/")) return <Music className="w-4 h-4 text-emerald-400" />;
    return <FileText className="w-4 h-4 text-rose-400" />;
  };

  return (
    <DashboardLayout
      title="Email & Google Drive"
      subtitle="Dashboard-linked Google OAuth 2.0 Inbox & Cloud Drive Explorer"
    >
      <div className="space-y-4">
        {/* Top Action Bar */}
        <div className="p-3 sm:p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {accounts.length > 0 ? (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942]">
                <Mail className="w-4 h-4 text-rose-400" />
                <select
                  value={selectedAccountKey}
                  onChange={(e) => setSelectedAccountKey(e.target.value)}
                  className="bg-transparent text-xs font-medium text-white focus:outline-none"
                >
                  {accounts.map((acc) => (
                    <option key={acc.accountKey} value={acc.accountKey} className="bg-[#111b21]">
                      {acc.email}
                    </option>
                  ))}
                </select>
                {selectedAccountKey && (
                  <button
                    onClick={() => handleDisconnectAccount(selectedAccountKey)}
                    title="Disconnect Google Account"
                    className="p-1 text-slate-400 hover:text-rose-400 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <div className="px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942] text-xs text-[#8696a0]">
                {loadingConfig ? "Checking OAuth status..." : "No Google account connected yet"}
              </div>
            )}

            {devices.length > 0 && (
              <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942]">
                <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                <select
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  className="bg-transparent text-xs text-slate-200 focus:outline-none"
                >
                  {devices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId} className="bg-[#111b21]">
                      {d.deviceModel} ({d.deviceId.slice(0, 6)}...)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setSetupOpen(true)}
              className="px-3 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] border border-[#2a3942] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition"
            >
              <Settings className="w-3.5 h-3.5 text-cyan-400" />
              <span>{configured ? "OAuth Config Ready" : "Setup OAuth Client ID"}</span>
            </button>

            <button
              onClick={() => handleStartOAuth("dashboard")}
              disabled={!configured}
              className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Connect on Dashboard</span>
            </button>

            <button
              onClick={() => handleStartOAuth("copy")}
              disabled={!configured}
              className="px-3 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] disabled:opacity-45 border border-[#2a3942] text-xs font-medium text-emerald-300 flex items-center gap-1.5 transition"
              title="Copy shareable Google OAuth permission link"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedAuthLink ? "Copied Link!" : "Copy Auth Link"}</span>
            </button>

            {selectedDeviceId && (
              <button
                onClick={() => handleStartOAuth("phone")}
                disabled={!configured}
                className="px-3 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] disabled:opacity-45 border border-[#2a3942] text-xs font-medium text-cyan-300 flex items-center gap-1.5 transition"
                title="Send OAuth consent notification directly to selected phone"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Send Link to Phone</span>
              </button>
            )}
          </div>
        </div>

        {/* Feedback Banners */}
        {statusBanner && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{statusBanner}</span>
            </div>
            <button onClick={() => setStatusBanner(null)} className="text-emerald-300">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {errorBanner && (
          <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button onClick={() => setErrorBanner("")} className="text-rose-300">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Mode Tabs: Gmail vs Drive */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-xl bg-[#111b21] border border-[#222d34]">
            <button
              onClick={() => setActiveTab("gmail")}
              className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition ${
                activeTab === "gmail"
                  ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                  : "text-[#8696a0] hover:text-white"
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Gmail Inbox</span>
            </button>
            <button
              onClick={() => setActiveTab("drive")}
              className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition ${
                activeTab === "drive"
                  ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                  : "text-[#8696a0] hover:text-white"
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>Google Drive</span>
            </button>
          </div>

          {selectedAccountKey && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (activeTab === "gmail") fetchGmail("", false);
                else fetchDrive("", false);
              }}
              className="flex items-center gap-2 w-full sm:w-auto"
            >
              <div className="relative flex-1 sm:w-72">
                <Search className="w-3.5 h-3.5 text-[#8696a0] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={activeTab === "gmail" ? gmailQuery : driveQuery}
                  onChange={(e) =>
                    activeTab === "gmail"
                      ? setGmailQuery(e.target.value)
                      : setDriveQuery(e.target.value)
                  }
                  placeholder={activeTab === "gmail" ? "Search Gmail..." : "Search Google Drive..."}
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#111b21] border border-[#222d34] text-xs text-white placeholder:text-[#8696a0] focus:outline-none focus:border-cyan-500/40"
                />
              </div>
              <button
                type="submit"
                className="p-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] border border-[#2a3942] text-slate-200"
                title="Search / Refresh"
              >
                <RefreshCw
                  className={`w-4 h-4 ${(gmailLoading || driveLoading) ? "animate-spin" : ""}`}
                />
              </button>
            </form>
          )}
        </div>

        {/* Content Area */}
        {!selectedAccountKey ? (
          <div className="p-8 sm:p-12 rounded-2xl bg-[#111b21] border border-[#222d34] text-center space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#202c33] border border-[#2a3942] flex items-center justify-center text-cyan-400">
              <Mail className="w-6 h-6" />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-white">
              {configured ? "Connect a Google Account" : "Configure Google OAuth Client ID"}
            </h3>
            <p className="text-xs text-[#8696a0] max-w-lg mx-auto leading-relaxed">
              {configured
                ? "Click 'Connect on Dashboard' above to link a Google account once via official OAuth 2.0. All Gmail messages and Google Drive files will appear here without loading the phone."
                : "Paste your free Google Cloud OAuth Client ID & Client Secret in 'Setup OAuth Client ID' (or set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in Vercel env) to enable Gmail & Drive."}
            </p>
          </div>
        ) : activeTab === "gmail" ? (
          <div className="rounded-2xl bg-[#111b21] border border-[#222d34] divide-y divide-[#222d34]">
            {gmailMessages.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#8696a0]">
                {gmailLoading ? "Loading Gmail messages..." : "No emails matched your query."}
              </div>
            ) : (
              gmailMessages.map((m) => (
                <button
                  key={m.id}
                  onClick={() => handleOpenEmailDetail(m.id)}
                  className="w-full text-left p-3.5 sm:p-4 hover:bg-[#18242b] transition flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      {m.unread && (
                        <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-white truncate">
                        {m.from}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm font-medium text-slate-200 truncate">
                      {m.subject}
                    </p>
                    <p className="text-[11px] text-[#8696a0] line-clamp-1">{m.snippet}</p>
                  </div>
                  <span className="text-[11px] font-mono text-[#8696a0] shrink-0">
                    {m.internalDate ? formatTimeAgo(m.internalDate) : m.date}
                  </span>
                </button>
              ))
            )}
            {gmailNextToken && (
              <div className="p-3 text-center">
                <button
                  onClick={() => fetchGmail(gmailNextToken, true)}
                  disabled={gmailLoading}
                  className="px-4 py-1.5 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-xs text-cyan-300"
                >
                  Load Older Emails
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {/* Drive Category Filter Pills */}
            <div className="flex flex-wrap gap-2">
              {[
                { id: "all", label: "All Files" },
                { id: "folders", label: "Folders" },
                { id: "images", label: "Photos" },
                { id: "videos", label: "Videos" },
                { id: "audio", label: "Audio" },
                { id: "documents", label: "Documents" },
              ].map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setDriveCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                    driveCategory === cat.id
                      ? "bg-cyan-500/20 border-cyan-500/40 text-cyan-300"
                      : "bg-[#111b21] border-[#222d34] text-[#8696a0] hover:text-white"
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="rounded-2xl bg-[#111b21] border border-[#222d34] divide-y divide-[#222d34]">
              {driveFiles.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#8696a0]">
                  {driveLoading ? "Loading Google Drive files..." : "No Drive files matched."}
                </div>
              ) : (
                driveFiles.map((f) => (
                  <div
                    key={f.id}
                    className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#18242b] transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[#202c33] border border-[#2a3942] flex items-center justify-center shrink-0">
                        {renderDriveIcon(f.mimeType)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-medium text-white truncate">
                          {f.name}
                        </p>
                        <p className="text-[11px] text-[#8696a0] font-mono">
                          {f.size ? formatFileSize(Number(f.size)) : "Folder / Workspace Doc"} •{" "}
                          {f.modifiedTime ? formatTimeAgo(new Date(f.modifiedTime).getTime()) : "—"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {f.webViewLink && (
                        <a
                          href={f.webViewLink}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2.5 py-1.5 rounded-lg bg-[#202c33] hover:bg-[#2a3942] border border-[#2a3942] text-[11px] text-slate-200 flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Open</span>
                        </a>
                      )}
                      {f.mimeType !== "application/vnd.google-apps.folder" && (
                        <button
                          onClick={() => handleDownloadDriveFile(f)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] text-emerald-300 flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          <span>Download</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
              {driveNextToken && (
                <div className="p-3 text-center">
                  <button
                    onClick={() => fetchDrive(driveNextToken, true)}
                    disabled={driveLoading}
                    className="px-4 py-1.5 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-xs text-cyan-300"
                  >
                    Load More Drive Files
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Email Detail Modal */}
      {(openMessage || loadingDetail) && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85dvh] rounded-2xl bg-[#111b21] border border-[#222d34] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-[#222d34] flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-white truncate">
                {loadingDetail ? "Loading email..." : openMessage?.subject}
              </h3>
              <button
                onClick={() => setOpenMessage(null)}
                className="p-1.5 rounded-lg bg-[#202c33] text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {openMessage && (
              <div className="p-4 overflow-y-auto space-y-3 text-xs">
                <div className="p-3 rounded-xl bg-[#0b141a] border border-[#222d34] space-y-1 text-[#8696a0]">
                  <p>
                    <strong className="text-slate-200">From:</strong> {openMessage.from}
                  </p>
                  {openMessage.to && (
                    <p>
                      <strong className="text-slate-200">To:</strong> {openMessage.to}
                    </p>
                  )}
                  <p>
                    <strong className="text-slate-200">Date:</strong> {openMessage.date}
                  </p>
                </div>

                {openMessage.attachments?.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {openMessage.attachments.map((att, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 rounded-lg bg-[#202c33] border border-[#2a3942] text-[11px] text-cyan-300 inline-flex items-center gap-1.5"
                      >
                        <Paperclip className="w-3 h-3" />
                        <span>{att.filename}</span>
                        {att.size > 0 && (
                          <span className="text-[#8696a0]">({formatFileSize(att.size)})</span>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                <pre className="whitespace-pre-wrap font-sans text-xs sm:text-sm text-slate-200 leading-relaxed p-3 rounded-xl bg-[#0b141a] border border-[#222d34]">
                  {openMessage.bodyText}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* OAuth Client ID Setup Modal */}
      {setupOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveOAuthApp}
            className="w-full max-w-lg rounded-2xl bg-[#111b21] border border-[#222d34] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                Google Cloud OAuth 2.0 Setup ({configSource})
              </h3>
              <button
                type="button"
                onClick={() => setSetupOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#0b141a] border border-[#222d34] text-[11px] text-[#8696a0] space-y-1.5">
              <p className="text-slate-200 font-semibold">
                Add this Authorized Redirect URI in Google Cloud Console:
              </p>
              <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#111b21] border border-[#2a3942] font-mono text-cyan-300 break-all">
                <span>{callbackUrl}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(callbackUrl);
                    setCopiedRedirect(true);
                    setTimeout(() => setCopiedRedirect(false), 1500);
                  }}
                  className="shrink-0 p-1 text-slate-300 hover:text-white"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
              {copiedRedirect && <p className="text-emerald-400">Copied Redirect URI!</p>}
              {clientIdPreview && <p>Current Client ID: {clientIdPreview}</p>}
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Google OAuth Client ID</label>
                <input
                  type="text"
                  required
                  value={clientIdInput}
                  onChange={(e) => setClientIdInput(e.target.value)}
                  placeholder="123456789-xxxx.apps.googleusercontent.com"
                  className="w-full px-3 py-2 rounded-xl bg-[#0b141a] border border-[#222d34] text-xs text-white focus:outline-none focus:border-cyan-500/40"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Google OAuth Client Secret
                </label>
                <input
                  type="password"
                  required
                  value={clientSecretInput}
                  onChange={(e) => setClientSecretInput(e.target.value)}
                  placeholder="GOCSPX-..."
                  className="w-full px-3 py-2 rounded-xl bg-[#0b141a] border border-[#222d34] text-xs text-white focus:outline-none focus:border-cyan-500/40"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSetupOpen(false)}
                className="px-3.5 py-2 rounded-xl bg-[#202c33] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingConfig}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
              >
                {savingConfig ? "Saving..." : "Save OAuth Keys"}
              </button>
            </div>
          </form>
        </div>
      )}
    </DashboardLayout>
  );
}
