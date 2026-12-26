"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Mic, MicOff, MonitorUp, Phone, PhoneOff, Video, VideoOff } from "lucide-react";
import { useStore } from "@/lib/collab/hooks";
import { ICE_SERVERS } from "@/lib/config";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/app/user-avatar";
import { useWorkspace } from "./context";
import { cn } from "@/lib/utils";

type Phase = "idle" | "ringing-out" | "ringing-in" | "connecting" | "live";
interface CallApi {
  phase: Phase;
  peer: { id: string; name: string } | null;
  call: (id: string, name: string) => void;
}
const CallContext = createContext<CallApi | null>(null);

/**
 * One-to-one audio/video call over WebRTC. The server only relays signalling
 * messages between the two people; media flows peer to peer. The camera and
 * microphone are requested only after both sides agree to the call.
 */
export function CallProvider({ children }: { children: React.ReactNode }) {
  const { client } = useWorkspace();
  const [phase, setPhase] = useState<Phase>("idle");
  const [peer, setPeer] = useState<{ id: string; name: string } | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [sharing, setSharing] = useState(false);
  const screen = useRef<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const pendingCandidates = useRef<RTCIceCandidateInit[]>([]);
  const peerRef = useRef<{ id: string; name: string } | null>(null);
  const phaseRef = useRef<Phase>("idle");
  phaseRef.current = phase;
  peerRef.current = peer;

  const cleanup = useCallback(() => {
    pc.current?.close();
    pc.current = null;
    local.current?.getTracks().forEach((t) => t.stop());
    local.current = null;
    screen.current?.getTracks().forEach((t) => t.stop());
    screen.current = null;
    setSharing(false);
    pendingCandidates.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setPhase("idle");
    setPeer(null);
    setMuted(false);
    setCameraOff(false);
  }, []);

  const getMedia = useCallback(async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: 640, height: 360 } });
      local.current = s;
      setLocalStream(s);
      return s;
    } catch {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        local.current = s;
        setLocalStream(s);
        setCameraOff(true);
        toast.info("No camera available. Joining with audio only.");
        return s;
      } catch {
        toast.error("Microphone access was blocked", { description: "Allow microphone access in your browser's site settings and try again." });
        return null;
      }
    }
  }, []);

  const createPc = useCallback((to: string, stream: MediaStream) => {
    const conn = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    stream.getTracks().forEach((t) => conn.addTrack(t, stream));
    conn.onicecandidate = (e) => { if (e.candidate) client.signal(to, "candidate", e.candidate.toJSON()); };
    conn.ontrack = (e) => setRemoteStream(e.streams[0] ?? null);
    conn.onconnectionstatechange = () => {
      if (conn.connectionState === "connected") setPhase("live");
      if (conn.connectionState === "failed") { toast.error("The call connection failed", { description: "A network or firewall may be blocking peer-to-peer media." }); client.signal(to, "hangup"); cleanup(); }
    };
    pc.current = conn;
    return conn;
  }, [client, cleanup]);

  const flushCandidates = async () => {
    for (const c of pendingCandidates.current) await pc.current?.addIceCandidate(c).catch(() => {});
    pendingCandidates.current = [];
  };

  useEffect(() => client.events.on("call:signal", async (s) => {
    const cur = peerRef.current;
    switch (s.kind) {
      case "ring":
        if (phaseRef.current !== "idle") { client.signal(s.from, "decline", { busy: true }); return; }
        setPeer({ id: s.from, name: s.fromName });
        setPhase("ringing-in");
        return;
      case "decline":
        if (cur?.id === s.from && phaseRef.current === "ringing-out") {
          toast.info((s.data as { busy?: boolean })?.busy ? `${s.fromName} is in another call` : `${s.fromName} declined the call`);
          cleanup();
        }
        return;
      case "accept": {
        if (cur?.id !== s.from || phaseRef.current !== "ringing-out") return;
        setPhase("connecting");
        const stream = await getMedia();
        if (!stream) { client.signal(s.from, "hangup"); cleanup(); return; }
        const conn = createPc(s.from, stream);
        const offer = await conn.createOffer();
        await conn.setLocalDescription(offer);
        client.signal(s.from, "offer", offer);
        return;
      }
      case "offer": {
        if (cur?.id !== s.from || !local.current) return;
        const conn = createPc(s.from, local.current);
        await conn.setRemoteDescription(s.data as RTCSessionDescriptionInit);
        await flushCandidates();
        const answer = await conn.createAnswer();
        await conn.setLocalDescription(answer);
        client.signal(s.from, "answer", answer);
        return;
      }
      case "answer":
        if (cur?.id !== s.from) return;
        await pc.current?.setRemoteDescription(s.data as RTCSessionDescriptionInit);
        await flushCandidates();
        return;
      case "candidate":
        if (cur?.id !== s.from) return;
        if (pc.current?.remoteDescription) await pc.current.addIceCandidate(s.data as RTCIceCandidateInit).catch(() => {});
        else pendingCandidates.current.push(s.data as RTCIceCandidateInit);
        return;
      case "hangup":
        if (cur?.id === s.from) { if (phaseRef.current !== "idle") toast.info(`${s.fromName} ended the call`); cleanup(); }
        return;
    }
  }), [client, cleanup, createPc, getMedia]);

  // Missed calls time out after 30 seconds.
  useEffect(() => {
    if (phase !== "ringing-out" && phase !== "ringing-in") return;
    const t = setTimeout(() => {
      if (phaseRef.current === "ringing-out") { toast.info("No answer"); if (peerRef.current) client.signal(peerRef.current.id, "hangup"); }
      cleanup();
    }, 30_000);
    return () => clearTimeout(t);
  }, [phase, client, cleanup]);

  useEffect(() => () => { if (peerRef.current) client.signal(peerRef.current.id, "hangup"); cleanup(); }, [client, cleanup]);

  const call = (id: string, name: string) => {
    if (!navigator.mediaDevices) return toast.error("Calls need a secure (https or localhost) page");
    setPeer({ id, name });
    setPhase("ringing-out");
    client.signal(id, "ring");
  };
  const accept = async () => {
    if (!peer) return;
    setPhase("connecting");
    const stream = await getMedia();
    if (!stream) { client.signal(peer.id, "decline"); cleanup(); return; }
    client.signal(peer.id, "accept");
  };
  const decline = () => { if (peer) client.signal(peer.id, "decline"); cleanup(); };
  const hangup = () => { if (peer) client.signal(peer.id, "hangup"); cleanup(); };
  const toggleMute = () => { local.current?.getAudioTracks().forEach((t) => (t.enabled = muted)); setMuted(!muted); };
  const toggleCamera = () => {
    const tracks = local.current?.getVideoTracks() ?? [];
    if (!tracks.length) return toast.info("No camera in this call");
    tracks.forEach((t) => (t.enabled = cameraOff));
    setCameraOff(!cameraOff);
  };

  const videoSender = () => pc.current?.getSenders().find((x) => x.track?.kind === "video" || x === screenSender.current) ?? null;
  const screenSender = useRef<RTCRtpSender | null>(null);
  const stopShare = async () => {
    const sender = screenSender.current;
    screenSender.current = null;
    const cam = local.current?.getVideoTracks()[0] ?? null;
    await sender?.replaceTrack(cam).catch(() => {});
    screen.current?.getTracks().forEach((t) => t.stop());
    screen.current = null;
    setSharing(false);
    if (local.current) setLocalStream(local.current);
  };
  /** Swaps the outgoing camera track for a screen capture, so no renegotiation is needed. */
  const shareScreen = async () => {
    if (sharing) return stopShare();
    const sender = videoSender();
    if (!sender) return toast.info("Screen sharing needs a camera call", { description: "This call started audio-only because no camera was found." });
    if (!navigator.mediaDevices?.getDisplayMedia) return toast.error("This browser can't share its screen");
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
    } catch {
      return; // picker cancelled
    }
    const track = s.getVideoTracks()[0];
    if (!track) return;
    await sender.replaceTrack(track);
    screenSender.current = sender;
    screen.current = s;
    setSharing(true);
    setLocalStream(s);
    track.addEventListener("ended", () => void stopShare());
  };

  return (
    <CallContext.Provider value={{ phase, peer, call }}>
      {children}
      {phase === "ringing-in" && peer && (
        <div className="fixed right-4 bottom-12 z-50 w-72 animate-in rounded-2xl border border-white/10 bg-surface-2/95 p-4 shadow-2xl backdrop-blur fade-in slide-in-from-bottom-2" role="alertdialog" aria-label="Incoming call">
          <div className="flex items-center gap-3">
            <span className="relative">
              <span className="absolute inset-0 animate-ping rounded-full bg-success/30" />
              <UserAvatar name={peer.name} color="#3ccf91" size="lg" />
            </span>
            <div>
              <p className="text-sm font-medium">{peer.name}</p>
              <p className="text-xs text-muted-foreground">wants to start a call</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={decline}><PhoneOff /> Decline</Button>
            <Button className="bg-success text-[#0b0d12] hover:bg-success/90" onClick={accept}><Phone /> Accept</Button>
          </div>
        </div>
      )}
      {(phase === "ringing-out" || phase === "connecting" || phase === "live") && peer && (
        <div className="fixed right-4 bottom-12 z-50 w-80 overflow-hidden rounded-2xl border border-white/10 bg-surface-2/95 shadow-2xl backdrop-blur" aria-label="Call">
          <div className="relative aspect-video bg-black/60">
            {remoteStream ? <VideoEl stream={remoteStream} className="h-full w-full object-contain" /> : (
              <div className="grid h-full place-items-center">
                <div className="text-center">
                  <UserAvatar name={peer.name} color="#a597ff" size="lg" className="mx-auto" />
                  <p className="mt-2 text-xs text-muted-foreground">{phase === "ringing-out" ? `Calling ${peer.name}…` : phase === "connecting" ? "Connecting…" : peer.name}</p>
                </div>
              </div>
            )}
            {localStream && !cameraOff && (
              <VideoEl stream={localStream} muted className={cn("absolute right-2 bottom-2 aspect-video w-24 rounded-lg border border-white/20 object-cover shadow-lg", !sharing && "[transform:scaleX(-1)]")} />
            )}
          </div>
          <div className="flex items-center justify-between gap-2 p-2.5">
            <span className="min-w-0 truncate pl-1 text-xs text-muted-foreground">{phase === "live" ? <><span className="mr-1.5 inline-block size-1.5 rounded-full bg-success align-middle" />With {peer.name}</> : "Waiting…"}</span>
            <div className="flex gap-1.5">
              <Button size="icon-sm" variant={muted ? "destructive" : "secondary"} onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"} disabled={!localStream}>{muted ? <MicOff /> : <Mic />}</Button>
              <Button size="icon-sm" variant={cameraOff ? "destructive" : "secondary"} onClick={toggleCamera} aria-label={cameraOff ? "Turn camera on" : "Turn camera off"} disabled={!localStream}>{cameraOff ? <VideoOff /> : <Video />}</Button>
              <Button size="icon-sm" variant={sharing ? "default" : "secondary"} onClick={() => void shareScreen()} aria-label={sharing ? "Stop sharing your screen" : "Share your screen"} aria-pressed={sharing} disabled={phase !== "live"}><MonitorUp /></Button>
              <Button size="icon-sm" variant="destructive" onClick={hangup} aria-label="End call"><PhoneOff /></Button>
            </div>
          </div>
        </div>
      )}
    </CallContext.Provider>
  );
}

function VideoEl({ stream, muted, className }: { stream: MediaStream; muted?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

export function CallButton() {
  const ctx = useContext(CallContext);
  const { client, detail, me } = useWorkspace();
  const state = useStore(client.store);
  if (!ctx) return null;
  const online = new Set(state.online);
  const others = detail.members.filter((m) => m.userId !== me.id && online.has(m.userId));
  const inCall = ctx.phase !== "idle";
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Start a call" className={cn(inCall && "text-success")}>
              <Video />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Audio and video call</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>Call someone in this room</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {others.length === 0 && <p className="px-2 py-2 text-xs text-muted-foreground">Nobody else is online right now.</p>}
        {others.map((m) => (
          <DropdownMenuItem key={m.userId} disabled={inCall} onSelect={() => ctx.call(m.userId, m.displayName)}>
            <UserAvatar name={m.displayName} color={m.color} size="xs" />
            {m.displayName}
            <Phone className="ml-auto size-3.5 text-muted-foreground" />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
