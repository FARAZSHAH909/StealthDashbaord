"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { database, auth } from "@/lib/firebase/client";
import { onAuthStateChanged } from "firebase/auth";
import { formatTimeAgo } from "@/lib/utils/formatters";
import {
  ref,
  onValue,
  set,
  update,
  push,
  get,
} from "firebase/database";
import {
  Cast,
  Play,
  Square,
  Smartphone,
  Wifi,
  ArrowLeft,
  Home,
  LayoutGrid,
  Bell,
  ArrowUp,
  ArrowDown,
  Settings,
  ShieldCheck,
  Radio,
  CheckCircle2,
  AlertTriangle,
  X,
  Maximize2,
  Minimize2,
} from "lucide-react";

const DEFAULT_STUN_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun3.l.google.com:19302" },
];

async function safeParseResponseJson(res) {
  try {
    const text = await res.text();
    if (!text || !text.trim()) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export default function RemoteLiveWebRtcPage() {
  const [devices, setDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [signalError, setSignalError] = useState(null);
  const [sessionState, setSessionState] = useState("IDLE");
  const [sessionDetail, setSessionDetail] = useState("");
  const [accessibilityReady, setAccessibilityReady] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [dcOpen, setDcOpen] = useState(false);
  const [statsInfo, setStatsInfo] = useState({ fps: 0, kbps: 0, path: "STUN/P2P" });
  const [tapRipple, setTapRipple] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Free STUN / Optional Free TURN Config Modal
  const [iceModalOpen, setIceModalOpen] = useState(false);
  const [turnUrls, setTurnUrls] = useState("");
  const [turnUsername, setTurnUsername] = useState("");
  const [turnCredential, setTurnCredential] = useState("");
  const [meteredApiUrl, setMeteredApiUrl] = useState("");
  const [iceSaveMsg, setIceSaveMsg] = useState("");

  const videoRef = useRef(null);
  const stageContainerRef = useRef(null);
  const pcRef = useRef(null);
  const dcRef = useRef(null);
  const offerAppliedRef = useRef("");
  const seenDeviceIceRef = useRef(new Set());
  const heartbeatTimerRef = useRef(null);
  const statsTimerRef = useRef(null);
  const prevBytesRef = useRef({ ts: 0, bytes: 0 });
  const pointerDownRef = useRef(null);
  const lastWheelAtRef = useRef(0);

  const buildRelayHeaders = useCallback(async () => {
    const headers = { "Content-Type": "application/json" };
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : "";
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {}
    return headers;
  }, []);

  const relayMutation = useCallback(
    async (action, deviceId, extra = {}) => {
      const headers = await buildRelayHeaders();
      const res = await fetch("/api/remote/signal", {
        method: "PATCH",
        headers,
        credentials: "same-origin",
        body: JSON.stringify({ action, deviceId, ...extra }),
      });
      if (!res.ok) {
        const errBody = (await safeParseResponseJson(res)) || {};
        throw new Error(errBody.error || `Relay HTTP ${res.status}`);
      }
      return (await safeParseResponseJson(res)) || { ok: true };
    },
    [buildRelayHeaders]
  );

  // Discover devices cleanly via both Firebase RTDB WebSocket + same-origin REST relay
  // so browser adblockers (ERR_BLOCKED_BY_CLIENT) or network switches cannot stall device discovery.
  useEffect(() => {
    let active = true;
    const remoteMap = new Map();
    const locMap = new Map();

    const applyRemoteObject = (val) => {
      remoteMap.clear();
      if (val && typeof val === "object") {
        for (const [id, data] of Object.entries(val)) {
          if (!data || typeof data !== "object") continue;
          remoteMap.set(id, {
            deviceId: id,
            deviceModel: data.device_model || "Android Device",
            onlineReady: Boolean(data.online_ready),
            readyAt: Number(data.ready_at || data.updated_at || 0),
            state: data.state || "IDLE",
          });
        }
      }
    };

    const applyLocationObject = (val) => {
      locMap.clear();
      if (val && typeof val === "object") {
        for (const [id, data] of Object.entries(val)) {
          const cur = data?.current || {};
          locMap.set(id, {
            deviceId: id,
            deviceModel: cur.device_model || "Android Device",
            onlineReady: false,
            readyAt: Number(cur.timestamp || 0),
            state: "IDLE",
          });
        }
      }
    };

    const syncCombinedDevices = () => {
      if (!active) return;
      const merged = new Map();
      for (const [id, info] of locMap.entries()) {
        merged.set(id, { ...info, webrtcReady: false });
      }
      for (const [id, info] of remoteMap.entries()) {
        const prev = merged.get(id) || {};
        merged.set(id, {
          ...prev,
          ...info,
          webrtcReady: Boolean(info.onlineReady),
          readyAt: info.readyAt || prev.readyAt || 0,
        });
      }
      const list = Array.from(merged.values()).sort((a, b) => (b.readyAt || 0) - (a.readyAt || 0));
      setDevices(list);
      setSelectedDeviceId((prev) => (prev || (list.length > 0 ? list[0].deviceId : "")));
    };

    const pollViaRelay = async () => {
      try {
        const headers = await buildRelayHeaders();
        const res = await fetch("/api/remote/signal", {
          method: "GET",
          headers,
          credentials: "same-origin",
          cache: "no-store",
        });
        const data = await safeParseResponseJson(res);
        if (!active || !res.ok || !data) return;
        applyRemoteObject(data.remoteSessions);
        applyLocationObject(data.deviceLocations);
        syncCombinedDevices();
        setSignalError(null);
        if (data.iceConfig && typeof data.iceConfig === "object") {
          setTurnUrls((prev) => prev || data.iceConfig.turn_urls || "");
          setTurnUsername((prev) => prev || data.iceConfig.turn_username || "");
          setTurnCredential((prev) => prev || data.iceConfig.turn_credential || "");
          setMeteredApiUrl((prev) => prev || data.iceConfig.metered_api_url || "");
        }
      } catch {}
    };

    pollViaRelay();
    const unsubAuth = onAuthStateChanged(auth, () => {
      pollViaRelay();
    });
    const pollTimer = setInterval(pollViaRelay, 4000);

    const unsubRemote = onValue(
      ref(database, "remote_sessions"),
      (snap) => {
        setSignalError(null);
        applyRemoteObject(snap.val());
        syncCombinedDevices();
      },
      (err) => {
        // Relay poll still keeps UI alive; only show if no devices loaded
        setSignalError((prev) => prev || "RTDB WebSocket notice: " + err.message);
      }
    );

    const unsubLoc = onValue(
      ref(database, "device_locations"),
      (snap) => {
        applyLocationObject(snap.val());
        syncCombinedDevices();
      },
      () => {}
    );

    get(ref(database, "admin_config/webrtc_ice")).then((snap) => {
      const v = snap.val();
      if (v && typeof v === "object") {
        setTurnUrls(v.turn_urls || "");
        setTurnUsername(v.turn_username || "");
        setTurnCredential(v.turn_credential || "");
        setMeteredApiUrl(v.metered_api_url || "");
      }
    }).catch(() => {});

    return () => {
      active = false;
      clearInterval(pollTimer);
      unsubAuth();
      unsubRemote();
      unsubLoc();
    };
  }, [buildRelayHeaders]);

  const cleanupWebRtc = useCallback(() => {
    if (heartbeatTimerRef.current) {
      clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (statsTimerRef.current) {
      clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
    try {
      if (dcRef.current) dcRef.current.close();
    } catch {}
    dcRef.current = null;
    setDcOpen(false);

    try {
      if (pcRef.current) pcRef.current.close();
    } catch {}
    pcRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    offerAppliedRef.current = "";
    seenDeviceIceRef.current.clear();
    setIsStreaming(false);
  }, []);

  const stopRemoteSession = useCallback(async () => {
    const devId = selectedDeviceId;
    cleanupWebRtc();
    setSessionState("IDLE");
    setSessionDetail("Session closed cleanly");
    if (devId) {
      const stopPayload = { command: "STOP", updated_at: Date.now() };
      update(ref(database, `remote_sessions/${devId}`), stopPayload).catch(() => {});
      relayMutation("update_session", devId, { payload: stopPayload }).catch(() => {});
    }
  }, [selectedDeviceId, cleanupWebRtc, relayMutation]);

  useEffect(() => {
    return () => {
      cleanupWebRtc();
    };
  }, [cleanupWebRtc]);

  const resolveBrowserIceServers = useCallback(async () => {
    const servers = [...DEFAULT_STUN_SERVERS];
    if (turnUrls.trim()) {
      const urls = turnUrls
        .split(/[,\n]+/)
        .map((u) => u.trim())
        .filter(Boolean);
      if (urls.length > 0) {
        const entry = { urls };
        if (turnUsername.trim()) entry.username = turnUsername.trim();
        if (turnCredential.trim()) entry.credential = turnCredential.trim();
        servers.push(entry);
      }
    }
    if (meteredApiUrl.trim().startsWith("https://")) {
      try {
        const res = await fetch(meteredApiUrl.trim());
        const arr = await safeParseResponseJson(res);
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (item && item.urls) servers.push(item);
          }
        }
      } catch {}
    }
    return servers;
  }, [turnUrls, turnUsername, turnCredential, meteredApiUrl]);

  const startRemoteSession = async () => {
    if (!selectedDeviceId) return;
    cleanupWebRtc();
    setSessionState("REQUESTING");
    setSessionDetail("Sending on-demand WebRTC start request to device...");

    const iceServers = await resolveBrowserIceServers();
    const pc = new RTCPeerConnection({ iceServers });
    pcRef.current = pc;

    pc.ontrack = (event) => {
      if (event.receiver) {
        try {
          if ("playoutDelayHint" in event.receiver) {
            event.receiver.playoutDelayHint = 0;
          }
          if ("jitterBufferTarget" in event.receiver) {
            event.receiver.jitterBufferTarget = 0;
          }
        } catch {}
      }
      const stream =
        event.streams && event.streams[0]
          ? event.streams[0]
          : new MediaStream([event.track]);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      setSessionDetail("Media stream received; finalizing real-time WebRTC ICE link...");
    };

    pc.ondatachannel = (event) => {
      const dc = event.channel;
      dcRef.current = dc;
      dc.onopen = () => setDcOpen(true);
      dc.onclose = () => setDcOpen(false);
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && selectedDeviceId) {
        const candPayload = {
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
        };
        // Always send via same-origin HTTPS relay so browser extensions/WebSocket blocks never leave ice_viewer empty
        relayMutation("push_ice", selectedDeviceId, { candidate: candPayload }).catch(() => {
          push(ref(database, `remote_sessions/${selectedDeviceId}/ice_viewer`), candPayload).catch(() => {});
        });
      }
    };

    pc.oniceconnectionstatechange = () => {
      const st = pc.iceConnectionState;
      if (st === "checking") {
        setSessionDetail("Negotiating direct peer path via ICE/STUN...");
      } else if (st === "connected" || st === "completed") {
        setIsStreaming(true);
        if (videoRef.current) {
          videoRef.current.play().catch(() => {});
        }
        setSessionDetail("Connected — live screen stream active.");
      } else if (st === "failed") {
        setIsStreaming(false);
        setSessionDetail(
          "WebRTC ICE failed across networks. Open 'Free STUN / TURN' and add a free Metered.ca TURN API URL if phone & PC are on different networks."
        );
      } else if (st === "disconnected") {
        setSessionDetail("WebRTC ICE temporarily disconnected; attempting recovery...");
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        setIsStreaming(true);
        if (videoRef.current) {
          videoRef.current.play().catch(() => {});
        }
      } else if (pc.connectionState === "failed") {
        setIsStreaming(false);
        setSessionDetail(
          "WebRTC connection failed. Add a free Metered TURN relay in 'Free STUN / TURN' if phone is on 4G/5G."
        );
      } else if (pc.connectionState === "disconnected") {
        setSessionDetail("WebRTC connection shifted; waiting for ICE recovery...");
      }
    };

    const requestId = `req_${Date.now()}`;
    const startPayload = {
      command: "START",
      request_id: requestId,
      requested_at: Date.now(),
      heartbeat_at: Date.now(),
      offer: null,
      answer: null,
      ice_device: null,
      ice_viewer: null,
    };
    try {
      setSignalError(null);
      await relayMutation("update_session", selectedDeviceId, { payload: startPayload });
      update(ref(database, `remote_sessions/${selectedDeviceId}`), startPayload).catch(() => {});
    } catch (err) {
      try {
        await update(ref(database, `remote_sessions/${selectedDeviceId}`), startPayload);
      } catch (sdkErr) {
        cleanupWebRtc();
        setSessionState("ERROR");
        setSessionDetail("Failed to write WebRTC start command to Firebase RTDB.");
        setSignalError("RTDB write error on remote_sessions: " + (sdkErr?.message || err.message));
        return;
      }
    }

    heartbeatTimerRef.current = setInterval(() => {
      if (selectedDeviceId) {
        const now = Date.now();
        set(ref(database, `remote_sessions/${selectedDeviceId}/heartbeat_at`), now).catch(() => {});
        relayMutation("update_session", selectedDeviceId, { payload: { heartbeat_at: now } }).catch(() => {});
      }
    }, 6000);

    statsTimerRef.current = setInterval(async () => {
      if (!pcRef.current) return;
      try {
        const stats = await pcRef.current.getStats();
        let fps = 0;
        let kbps = null;
        let path = "STUN/P2P";
        stats.forEach((report) => {
          if (report.type === "inbound-rtp" && report.kind === "video") {
            fps = Math.round(report.framesPerSecond || 0);
            const now = Date.now();
            if (prevBytesRef.current.ts > 0 && now > prevBytesRef.current.ts) {
              const dt = (now - prevBytesRef.current.ts) / 1000;
              kbps = Math.max(0, Math.round(((report.bytesReceived - prevBytesRef.current.bytes) * 8) / dt / 1000));
            }
            prevBytesRef.current = { ts: now, bytes: report.bytesReceived || 0 };
          }
          if (report.type === "candidate-pair" && report.state === "succeeded") {
            const localCand = stats.get(report.localCandidateId);
            if (localCand?.candidateType === "relay") {
              path = "TURN Relay";
            }
          }
        });
        setStatsInfo((prev) => ({
          fps,
          kbps: kbps !== null ? kbps : prev.kbps,
          path,
        }));
      } catch {}
    }, 2000);
  };

  // Subscribe to signaling changes on active device via both WebSocket + same-origin REST relay
  useEffect(() => {
    if (!selectedDeviceId) return;
    let active = true;

    const processSessionSnapshot = async (val) => {
      if (!active || !val || typeof val !== "object") return;
      if (val.state) setSessionState(val.state);
      if (typeof val.detail === "string") setSessionDetail(val.detail);
      setAccessibilityReady(Boolean(val.accessibility_ready));

      const pc = pcRef.current;
      if (!pc) return;

      // Apply device SDP offer once
      if (val.offer?.sdp && offerAppliedRef.current !== val.offer.sdp) {
        offerAppliedRef.current = val.offer.sdp;
        try {
          await pc.setRemoteDescription(
            new RTCSessionDescription({ type: val.offer.type || "offer", sdp: val.offer.sdp })
          );
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          const answerPayload = { type: answer.type, sdp: answer.sdp };
          set(ref(database, `remote_sessions/${selectedDeviceId}/answer`), answerPayload).catch(() => {});
          await relayMutation("update_session", selectedDeviceId, {
            payload: { answer: answerPayload },
          }).catch(() => {});
        } catch (err) {
          setSessionDetail("WebRTC SDP handshake error: " + err.message);
        }
      }

      // Add device ICE candidates incrementally
      if (val.ice_device && pc.remoteDescription) {
        for (const [key, cand] of Object.entries(val.ice_device)) {
          if (seenDeviceIceRef.current.has(key) || !cand?.candidate) continue;
          seenDeviceIceRef.current.add(key);
          try {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          } catch {}
        }
      }
    };

    const sessionRef = ref(database, `remote_sessions/${selectedDeviceId}`);
    const unsub = onValue(sessionRef, (snap) => {
      processSessionSnapshot(snap.val());
    });

    const relayPoll = setInterval(async () => {
      try {
        const headers = await buildRelayHeaders();
        const res = await fetch(`/api/remote/signal?deviceId=${encodeURIComponent(selectedDeviceId)}`, {
          method: "GET",
          headers,
          credentials: "same-origin",
          cache: "no-store",
        });
        const data = await safeParseResponseJson(res);
        if (res.ok && data?.session) {
          await processSessionSnapshot(data.session);
        }
      } catch {}
    }, 1500);

    return () => {
      active = false;
      clearInterval(relayPoll);
      unsub();
    };
  }, [selectedDeviceId, buildRelayHeaders, relayMutation]);

  const sendControlCommand = useCallback((payload) => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== "open") return false;
    try {
      dc.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }, []);

  const getNormalizedCoords = (e) => {
    const el = videoRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const clientX = e.clientX ?? e.changedTouches?.[0]?.clientX;
    const clientY = e.clientY ?? e.changedTouches?.[0]?.clientY;
    if (clientX == null || clientY == null) return null;
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x, y, px: clientX - rect.left, py: clientY - rect.top };
  };

  const handlePointerDown = (e) => {
    if (!isStreaming) return;
    const coords = getNormalizedCoords(e);
    if (coords) {
      pointerDownRef.current = { ...coords, ts: Date.now() };
    }
  };

  const handlePointerUp = (e) => {
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    if (!start || !isStreaming) return;
    const end = getNormalizedCoords(e) || start;
    const dist = Math.hypot(end.x - start.x, end.y - start.y);
    const elapsed = Date.now() - start.ts;

    setTapRipple({ x: end.px, y: end.py, id: Date.now() });
    setTimeout(() => setTapRipple(null), 450);

    if (dist > 0.03) {
      sendControlCommand({
        type: "swipe",
        x1: Number(start.x.toFixed(4)),
        y1: Number(start.y.toFixed(4)),
        x2: Number(end.x.toFixed(4)),
        y2: Number(end.y.toFixed(4)),
        durationMs: Math.min(220, Math.max(85, Math.round(elapsed * 0.45))),
      });
    } else if (elapsed > 480) {
      sendControlCommand({
        type: "long_press",
        x: Number(end.x.toFixed(4)),
        y: Number(end.y.toFixed(4)),
      });
    } else {
      sendControlCommand({
        type: "tap",
        x: Number(end.x.toFixed(4)),
        y: Number(end.y.toFixed(4)),
      });
    }
  };

  const handleVideoWheel = (e) => {
    if (!isStreaming) return;
    const now = Date.now();
    if (now - lastWheelAtRef.current < 110) return;
    lastWheelAtRef.current = now;
    const coords = getNormalizedCoords(e) || { x: 0.5, y: 0.5 };
    const scrollDown = e.deltaY > 0;
    const yStart = scrollDown ? 0.68 : 0.32;
    const yEnd = scrollDown ? 0.34 : 0.66;
    sendControlCommand({
      type: "swipe",
      x1: Number(coords.x.toFixed(4)),
      y1: yStart,
      x2: Number(coords.x.toFixed(4)),
      y2: yEnd,
      durationMs: 110,
    });
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && stageContainerRef.current) {
        await stageContainerRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {}
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const handleSaveIceConfig = async (e) => {
    e.preventDefault();
    const payload = {
      turn_urls: turnUrls.trim(),
      turn_username: turnUsername.trim(),
      turn_credential: turnCredential.trim(),
      metered_api_url: meteredApiUrl.trim(),
      updated_at: Date.now(),
    };
    try {
      await relayMutation("ice_config", "", { payload });
      set(ref(database, "admin_config/webrtc_ice"), payload).catch(() => {});
      setIceSaveMsg("STUN/TURN relay config saved cleanly for both Dashboard & Phone.");
      setTimeout(() => {
        setIceSaveMsg("");
        setIceModalOpen(false);
      }, 900);
    } catch (err) {
      try {
        await set(ref(database, "admin_config/webrtc_ice"), payload);
        setIceSaveMsg("STUN/TURN relay config saved cleanly for both Dashboard & Phone.");
      } catch (sdkErr) {
        setIceSaveMsg("Failed to save ICE config: " + (sdkErr?.message || err.message));
      }
    }
  };

  const activeDevice = devices.find((d) => d.deviceId === selectedDeviceId);

  return (
    <DashboardLayout
      title="Remote Live (WebRTC)"
      subtitle="Low-latency cross-network P2P screen view & Accessibility remote control (On-Demand Zero Idle)"
    >
      <div className="p-3 sm:p-6 space-y-4">
        {/* Top Controls Card */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-[#111b21] border border-[#222d34] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 bg-[#202c33] border border-[#2a3942] rounded-xl px-3 py-1.5">
              <Smartphone className="w-4 h-4 text-emerald-400" />
              <select
                value={selectedDeviceId}
                onChange={(e) => {
                  cleanupWebRtc();
                  setSelectedDeviceId(e.target.value);
                }}
                className="bg-transparent text-xs font-medium text-white focus:outline-none"
              >
                {devices.length === 0 ? (
                  <option value="" className="bg-[#111b21]">
                    Waiting for online device...
                  </option>
                ) : (
                  devices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId} className="bg-[#111b21]">
                      {d.deviceModel} ({d.deviceId.slice(0, 8)}...) {d.webrtcReady ? "• WebRTC Ready" : "• Sync App"}
                    </option>
                  ))
                )}
              </select>
            </div>

            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-mono border flex items-center gap-1.5 ${
                isStreaming
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                  : sessionState === "PERMISSION_DENIED"
                  ? "bg-rose-500/15 text-rose-300 border-rose-500/40"
                  : "bg-[#202c33] text-cyan-300 border-[#2a3942]"
              }`}
            >
              <Radio className={`w-3 h-3 ${isStreaming ? "animate-pulse" : ""}`} />
              <span>{sessionState}</span>
            </span>

            {isStreaming && (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-mono bg-[#0c1317] border border-[#222d34] text-slate-300">
                {statsInfo.fps} fps • {statsInfo.kbps} kbps • {statsInfo.path}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setIceModalOpen(true)}
              className="px-3 py-2 text-xs font-medium rounded-xl bg-[#202c33] hover:bg-[#2a3942] border border-[#2a3942] text-slate-200 flex items-center gap-1.5 transition"
            >
              <Settings className="w-3.5 h-3.5 text-cyan-400" />
              <span>Free STUN / TURN</span>
            </button>

            {!isStreaming ? (
              <button
                onClick={startRemoteSession}
                disabled={!selectedDeviceId}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 flex items-center gap-1.5 transition"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start Live Session</span>
              </button>
            ) : (
              <button
                onClick={stopRemoteSession}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 flex items-center gap-1.5 transition"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop Stream</span>
              </button>
            )}
          </div>
        </div>

        {/* Status Info / OS Consent Notice */}
        {signalError && (
          <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{signalError}</span>
          </div>
        )}
        <div className="px-3.5 py-2.5 rounded-xl bg-[#111b21] border border-[#222d34] flex flex-wrap items-center justify-between gap-2 text-xs text-[#8696a0]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              {sessionDetail ||
                "Uses Google Free STUN (+ optional free Metered/TURN relay) over Firebase RTDB signaling across separate networks."}
            </span>
          </div>
          {activeDevice && (
            <span className="font-mono text-[11px] text-slate-400">
              Last seen: {activeDevice.readyAt ? formatTimeAgo(activeDevice.readyAt) : "—"} •{" "}
              {accessibilityReady ? "Touch Control Ready" : "Enable Accessibility on Phone for Touch"}
            </span>
          )}
        </div>

        {/* Interactive Phone Screen Stage + Hardware Navigation Bar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div
            ref={stageContainerRef}
            className={`lg:col-span-8 rounded-2xl bg-[#0b141a] border border-[#222d34] flex flex-col items-center justify-center relative ${
              isFullscreen ? "p-2 h-screen w-screen" : "p-1.5 sm:p-3 min-h-[78dvh]"
            }`}
          >
            {isStreaming && (
              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? "Exit Full Screen" : "Expand to Full Screen"}
                className="absolute top-3 right-3 z-20 px-2.5 py-1.5 rounded-xl bg-[#111b21]/85 hover:bg-[#202c33] border border-[#2a3942] text-xs font-medium text-slate-200 flex items-center gap-1.5 backdrop-blur transition"
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Exit Full</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Full Screen</span>
                  </>
                )}
              </button>
            )}
            <div
              className={`relative inline-flex items-center justify-center rounded-2xl overflow-hidden border border-[#2a3942] bg-black shadow-2xl ${
                isFullscreen ? "h-[96dvh]" : "max-h-[86dvh]"
              }`}
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                draggable={false}
                onPlaying={() => setIsStreaming(true)}
                onPointerDown={handlePointerDown}
                onPointerUp={handlePointerUp}
                onWheel={handleVideoWheel}
                className={
                  isStreaming
                    ? isFullscreen
                      ? "h-[96dvh] w-auto object-contain select-none touch-none cursor-crosshair"
                      : "h-[84dvh] max-h-[84dvh] w-auto object-contain select-none touch-none cursor-crosshair"
                    : "w-0 h-0 opacity-0 absolute pointer-events-none"
                }
              />
              {tapRipple && (
                <span
                  key={tapRipple.id}
                  style={{ left: tapRipple.px - 14, top: tapRipple.py - 14 }}
                  className="pointer-events-none absolute w-7 h-7 rounded-full border-2 border-emerald-400 bg-emerald-400/25 animate-ping"
                />
              )}

              {!isStreaming && (
                <div className="p-8 sm:p-12 text-center space-y-3 max-w-md">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-[#111b21] border border-[#222d34] flex items-center justify-center text-cyan-400">
                    <Cast className="w-7 h-7" />
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-white">
                    Remote Live Screen Standby (0% CPU Idle)
                  </h3>
                  <p className="text-xs text-[#8696a0] leading-relaxed">
                    Click <strong className="text-emerald-300">Start Live Session</strong> to wake the
                    device&apos;s hardware WebRTC encoder on demand. Approve the system{" "}
                    <em>Screen Capture</em> consent prompt once on the phone to begin streaming.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Right Panel: Touch Gestures & System Navigation Controls */}
          <div className="lg:col-span-4 rounded-2xl bg-[#111b21] border border-[#222d34] p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-[#222d34] pb-2.5">
              <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                Remote Controls
              </h4>
              <span
                className={`text-[10px] px-2 py-0.5 rounded font-mono ${
                  dcOpen
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-[#202c33] text-[#8696a0]"
                }`}
              >
                {dcOpen ? "DataChannel Open" : "Waiting Channel"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => sendControlCommand({ type: "action", action: "back" })}
                disabled={!dcOpen}
                className="p-3 rounded-xl bg-[#202c33] hover:bg-[#2a3942] disabled:opacity-40 border border-[#2a3942] text-xs font-medium text-white flex items-center justify-center gap-2 transition"
              >
                <ArrowLeft className="w-4 h-4 text-cyan-400" />
                <span>Back</span>
              </button>
              <button
                onClick={() => sendControlCommand({ type: "action", action: "home" })}
                disabled={!dcOpen}
                className="p-3 rounded-xl bg-[#202c33] hover:bg-[#2a3942] disabled:opacity-40 border border-[#2a3942] text-xs font-medium text-white flex items-center justify-center gap-2 transition"
              >
                <Home className="w-4 h-4 text-emerald-400" />
                <span>Home</span>
              </button>
              <button
                onClick={() => sendControlCommand({ type: "action", action: "recents" })}
                disabled={!dcOpen}
                className="p-3 rounded-xl bg-[#202c33] hover:bg-[#2a3942] disabled:opacity-40 border border-[#2a3942] text-xs font-medium text-white flex items-center justify-center gap-2 transition"
              >
                <LayoutGrid className="w-4 h-4 text-purple-400" />
                <span>Recents</span>
              </button>
              <button
                onClick={() => sendControlCommand({ type: "action", action: "notifications" })}
                disabled={!dcOpen}
                className="p-3 rounded-xl bg-[#202c33] hover:bg-[#2a3942] disabled:opacity-40 border border-[#2a3942] text-xs font-medium text-white flex items-center justify-center gap-2 transition"
              >
                <Bell className="w-4 h-4 text-amber-400" />
                <span>Shade</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() =>
                  sendControlCommand({ type: "swipe", x1: 0.5, y1: 0.7, x2: 0.5, y2: 0.28, durationMs: 320 })
                }
                disabled={!dcOpen}
                className="p-2.5 rounded-xl bg-[#0c1317] hover:bg-[#202c33] disabled:opacity-40 border border-[#222d34] text-xs text-slate-200 flex items-center justify-center gap-1.5 transition"
              >
                <ArrowDown className="w-3.5 h-3.5 text-emerald-400" />
                <span>Scroll Down</span>
              </button>
              <button
                onClick={() =>
                  sendControlCommand({ type: "swipe", x1: 0.5, y1: 0.3, x2: 0.5, y2: 0.72, durationMs: 320 })
                }
                disabled={!dcOpen}
                className="p-2.5 rounded-xl bg-[#0c1317] hover:bg-[#202c33] disabled:opacity-40 border border-[#222d34] text-xs text-slate-200 flex items-center justify-center gap-1.5 transition"
              >
                <ArrowUp className="w-3.5 h-3.5 text-cyan-400" />
                <span>Scroll Up</span>
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#0c1317] border border-[#222d34] text-[11px] text-[#8696a0] space-y-1">
              <p className="font-semibold text-slate-200">How Gesture Control Works:</p>
              <p>• Click/Tap anywhere on the live phone video to tap on screen.</p>
              <p>• Click and drag smoothly to swipe or scroll lists.</p>
              <p>• Hold 0.5s+ for long press.</p>
            </div>
          </div>
        </div>
      </div>

      {/* Free STUN / Optional Free TURN Config Modal */}
      {iceModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#111b21] border border-[#2a3942] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Wifi className="w-4 h-4 text-cyan-400" />
                <span>Cross-Network ICE (Free STUN + Optional TURN)</span>
              </h3>
              <button onClick={() => setIceModalOpen(false)} className="text-[#8696a0] hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#8696a0] leading-relaxed">
              Free public Google STUN servers work automatically. For strict mobile 4G/5G carrier networks,
              you can optionally paste a free <span className="text-cyan-300">Metered.ca OpenRelay</span> API
              URL or custom TURN server below (synced automatically to your phone).
            </p>

            <form onSubmit={handleSaveIceConfig} className="space-y-3 text-xs">
              <div>
                <label className="text-[#8696a0] block mb-1">Optional Free Metered TURN API URL</label>
                <input
                  type="url"
                  value={meteredApiUrl}
                  onChange={(e) => setMeteredApiUrl(e.target.value)}
                  placeholder="https://yourapp.metered.live/api/v1/turn/credentials?apiKey=..."
                  className="w-full px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942] text-white"
                />
              </div>

              <div>
                <label className="text-[#8696a0] block mb-1">Custom TURN URLs (comma-separated)</label>
                <input
                  type="text"
                  value={turnUrls}
                  onChange={(e) => setTurnUrls(e.target.value)}
                  placeholder="turn:global.relay.metered.ca:80, turn:global.relay.metered.ca:443?transport=tcp"
                  className="w-full px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942] text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[#8696a0] block mb-1">TURN Username</label>
                  <input
                    type="text"
                    value={turnUsername}
                    onChange={(e) => setTurnUsername(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942] text-white"
                  />
                </div>
                <div>
                  <label className="text-[#8696a0] block mb-1">TURN Credential</label>
                  <input
                    type="password"
                    value={turnCredential}
                    onChange={(e) => setTurnCredential(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942] text-white"
                  />
                </div>
              </div>

              {iceSaveMsg && (
                <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-300 flex items-center gap-1.5">
                  {iceSaveMsg.startsWith("Failed") ? (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>{iceSaveMsg}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIceModalOpen(false)}
                  className="px-3 py-2 rounded-xl bg-[#202c33] text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold"
                >
                  Save ICE Config
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
