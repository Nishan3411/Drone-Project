import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import { Camera, Circle, Crosshair, Maximize2, ScanSearch, Video } from "lucide-react";
import type { Detection } from "@/lib/mission-types";
import { DataState } from "@/components/shared/data-state";

/** The part of the bundled IAF flood clip that shows people stranded in the river. */
const DEMO_CLIP = { url: "/samples/flood-rescue.webm", start: 12, end: 43 };

/** Loops the demo flood footage as the drone camera picture (muted, no controls). */
function DemoFootage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const loop = () => {
      if (video.currentTime < DEMO_CLIP.start || video.currentTime >= DEMO_CLIP.end)
        video.currentTime = DEMO_CLIP.start;
    };
    video.addEventListener("timeupdate", loop);
    video.addEventListener("loadedmetadata", loop);
    return () => {
      video.removeEventListener("timeupdate", loop);
      video.removeEventListener("loadedmetadata", loop);
    };
  }, []);
  return (
    <video
      ref={videoRef}
      src={DEMO_CLIP.url}
      autoPlay
      muted
      loop
      playsInline
      aria-label="Recorded flood footage used as the demo drone camera"
      className="absolute inset-0 size-full object-cover"
    />
  );
}

function BoundingBox({
  d,
  selected,
  onSelect,
}: {
  d: Detection;
  selected: boolean;
  onSelect: () => void;
}) {
  if (d.status === "LOST") return null;
  const tone = selected ? "border-warning text-warning" : "border-primary text-primary";
  return (
    <button
      onClick={onSelect}
      style={{
        left: `${d.box.x * 100}%`,
        top: `${d.box.y * 100}%`,
        width: `${d.box.w * 100}%`,
        height: `${d.box.h * 100}%`,
      }}
      className={cn(
        "absolute border transition-all duration-500 animate-in fade-in zoom-in-95",
        tone,
        selected && "shadow-[0_0_18px_-4px_currentColor]",
      )}
      aria-label={`${d.label} ${d.confidence}% ${d.id}`}
    >
      <span className="absolute -left-px -top-px size-2 border-l-2 border-t-2 border-current" />
      <span className="absolute -right-px -top-px size-2 border-r-2 border-t-2 border-current" />
      <span className="absolute -bottom-px -left-px size-2 border-b-2 border-l-2 border-current" />
      <span className="absolute -bottom-px -right-px size-2 border-b-2 border-r-2 border-current" />
      <span className="num absolute -top-5 left-0 whitespace-nowrap bg-background/85 px-1 py-0.5 text-[10px] font-semibold tracking-wide">
        {d.label.toUpperCase()} {d.confidence.toFixed(1)}%
      </span>
      <span className="num absolute -bottom-4 right-0 text-[9px] opacity-80">{d.id}</span>
    </button>
  );
}

export function LiveDroneFeed({ className }: { className?: string }) {
  const feedRef = useRef<HTMLDivElement>(null);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void feedRef.current?.requestFullscreen?.();
  };
  const {
    detections,
    selectedTargetId,
    selectTarget,
    telemetry,
    utcTime,
    missionState,
    connections,
    demoMode,
    verifiedRescueTargets,
  } = useMission();

  if (connections.camera !== "CONNECTED") {
    return (
      <div className={cn("panel overflow-hidden", className)}>
        <DataState state="unavailable" title="Camera feed unavailable">
          Enable Demo Mission Mode or connect a live camera source.
        </DataState>
      </div>
    );
  }

  return (
    <div ref={feedRef} className={cn("panel relative overflow-hidden", className)}>
      {/* simulated aerial scene (shown when no footage is playing) */}
      <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_20%_10%,color-mix(in_oklab,var(--secondary)_16%,transparent),transparent_60%),radial-gradient(100%_80%_at_80%_90%,color-mix(in_oklab,var(--success)_10%,transparent),transparent_60%)] bg-surface" />
      {demoMode && <DemoFootage />}
      {demoMode && (
        <span className="absolute bottom-12 right-3 z-[1] rounded-sm bg-background/70 px-1.5 py-0.5 text-[9px] text-muted-foreground">
          Footage: Indian Air Force / Govt. of India (GODL-India)
        </span>
      )}
      <div className={cn("tech-grid absolute inset-0", demoMode ? "opacity-15" : "opacity-40")} />
      <svg
        className={cn("absolute inset-0 size-full opacity-45", demoMode && "hidden")}
        viewBox="0 0 100 60"
        aria-hidden
      >
        <path
          d="M-5 42 L40 20 L58 26 L105 8"
          stroke="var(--muted-foreground)"
          strokeWidth="0.4"
          fill="none"
          opacity="0.5"
        />
        <path
          d="M-5 52 L30 38 L70 44 L105 30"
          stroke="var(--muted-foreground)"
          strokeWidth="0.3"
          fill="none"
          opacity="0.35"
        />
        <rect x="12" y="26" width="14" height="10" fill="var(--muted-foreground)" opacity="0.08" />
        <rect x="62" y="14" width="18" height="12" fill="var(--muted-foreground)" opacity="0.07" />
        <rect x="40" y="42" width="22" height="14" fill="var(--muted-foreground)" opacity="0.06" />
        <circle cx="82" cy="46" r="7" fill="var(--secondary)" opacity="0.08" />
      </svg>
      <div className="pointer-events-none absolute inset-x-0 h-16 bg-gradient-to-b from-primary/8 to-transparent animate-[scan_6s_linear_infinite]" />

      {/* HUD top */}
      <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-sm border border-destructive/50 bg-background/70 px-2 py-0.5 text-[10px] font-bold tracking-[0.14em] text-destructive">
            <Circle className="size-2 fill-current animate-[pulse-live_2s_ease-in-out_infinite]" />
            REC
          </span>
          <span className="num rounded-sm border border-border bg-background/70 px-2 py-0.5 text-[10px] font-semibold text-primary">
            {demoMode ? "DEMO · RECORDED FLOOD FOOTAGE" : "LIVE · 30 FPS · 1920×1080"}
          </span>
          <span className="num rounded-sm border border-border bg-background/70 px-2 py-0.5 text-[10px] text-muted-foreground">
            CAM: EO/IR WIDE
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="num rounded-sm border border-border bg-background/70 px-2 py-0.5 text-[10px] text-muted-foreground">
            {utcTime} UTC
          </span>
          <button
            onClick={toggleFullscreen}
            className="grid size-7 place-items-center rounded-sm border border-border bg-background/70 text-muted-foreground hover:text-primary"
            aria-label="Expand feed"
          >
            <Maximize2 className="size-3.5" />
          </button>
        </div>
      </div>

      {/* crosshair */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-primary/40">
        <Crosshair className="size-12" strokeWidth={0.8} />
      </div>
      <div className="pointer-events-none absolute inset-6 border border-primary/10" />

      {/* detections (simulated tracks; the demo footage is analysed on Rescue Detection) */}
      <div className={cn("absolute inset-0", demoMode && "hidden")}>
        {detections.map((d) => (
          <BoundingBox
            key={d.id}
            d={d}
            selected={d.id === selectedTargetId}
            onSelect={() => selectTarget(d.id)}
          />
        ))}
      </div>

      {/* HUD bottom */}
      <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background/70 px-3 py-2 backdrop-blur-sm">
        <div className="num flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
          <span>
            LAT <span className="text-foreground">{telemetry.lat.toFixed(4)}° N</span>
          </span>
          <span>
            LNG <span className="text-foreground">{telemetry.lng.toFixed(4)}° E</span>
          </span>
          <span>
            ALT <span className="text-foreground">{telemetry.altitude.toFixed(1)} m</span>
          </span>
          <span>
            HDG <span className="text-foreground">{telemetry.heading.toFixed(0)}°</span>
          </span>
          <span>
            MODE{" "}
            <span className="text-primary">{missionState === "MANUAL" ? "MANUAL" : "AUTO"}</span>
          </span>
        </div>
        <div className="num flex items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1 text-primary">
            <Video className="size-3.5" /> EDGE AI ACTIVE
          </span>
          {demoMode ? (
            <Link
              to="/detection"
              className="inline-flex items-center gap-1 rounded-sm bg-primary px-2 py-0.5 font-semibold text-primary-foreground hover:bg-primary/90"
            >
              <ScanSearch className="size-3.5" /> Analyse with AI
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <Camera className="size-3.5" /> {detections.filter((d) => d.status !== "LOST").length}{" "}
              TRACKS
            </span>
          )}
          {demoMode && verifiedRescueTargets.length > 0 && (
            <span className="text-destructive">{verifiedRescueTargets.length} CONFIRMED</span>
          )}
        </div>
      </div>
    </div>
  );
}
