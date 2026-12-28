import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Maximize2, VideoOff } from "lucide-react";
import { useMission } from "@/lib/mission-store";
import { cn } from "@/lib/utils";
import type { Detection } from "@/lib/mission-types";
import { DEMO_CLIP, DEMO_POSTER } from "@/lib/demo-footage";

/** Loops the demo flood footage (muted, no controls). */
export function DemoFootage({ className }: { className?: string }) {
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
      poster={DEMO_POSTER}
      autoPlay
      muted
      loop
      playsInline
      aria-label="Demo flood video used as the scout drone's camera"
      className={cn("absolute inset-0 size-full object-cover", className)}
    />
  );
}

function BoundingBox({ d }: { d: Detection }) {
  if (d.status === "LOST") return null;
  return (
    <span
      style={{
        left: `${d.box.x * 100}%`,
        top: `${d.box.y * 100}%`,
        width: `${d.box.w * 100}%`,
        height: `${d.box.h * 100}%`,
      }}
      className="absolute rounded-sm border-2 border-destructive"
      aria-label={`${d.label} ${d.confidence.toFixed(1)}%`}
    />
  );
}

/**
 * The scout drone's camera: the bundled flood video in demo mode, or the live AI boxes when a
 * drone camera is connected. The AI itself runs on the detection page.
 */
export function ScoutCamera({ className }: { className?: string }) {
  const feedRef = useRef<HTMLDivElement>(null);
  const { detections, connections, demoMode } = useMission();
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void feedRef.current?.requestFullscreen?.();
  };

  const available = demoMode || connections.camera === "CONNECTED";

  return (
    <div ref={feedRef} className={cn("relative aspect-video bg-black", className)}>
      {available ? (
        <>
          {demoMode ? (
            <DemoFootage />
          ) : (
            <div className="absolute inset-0">
              {detections.map((d) => (
                <BoundingBox key={d.id} d={d} />
              ))}
            </div>
          )}
          <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
            <span className="size-2 rounded-full bg-destructive animate-[pulse-live_2s_ease-in-out_infinite]" />
            Scout camera
          </span>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="absolute right-2 top-2 grid size-7 place-items-center rounded-md bg-black/60 text-white transition-colors hover:bg-black/80"
            aria-label="Show the camera full screen"
            title="Full screen"
          >
            <Maximize2 className="size-3.5" />
          </button>
        </>
      ) : (
        <div className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-white/80">
          <div>
            <VideoOff className="mx-auto mb-2 size-6" />
            No camera connected
          </div>
        </div>
      )}
    </div>
  );
}

/** Small picture-in-picture of the scout drone's camera for the dashboard. */
export function LiveDroneFeed({ className }: { className?: string }) {
  const { demoMode, verifiedRescueTargets } = useMission();

  return (
    <section aria-label="Scout camera" className={cn("glass overflow-hidden", className)}>
      <ScoutCamera />
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <div className="min-w-0 text-xs text-muted-foreground">
          {demoMode ? "Demo flood video" : "Live drone camera"}
          {verifiedRescueTargets.length > 0 &&
            ` · ${verifiedRescueTargets.length} ${verifiedRescueTargets.length === 1 ? "person" : "people"} confirmed`}
        </div>
        <Link
          to="/detection"
          className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-primary hover:underline"
        >
          Scan with AI <ArrowRight className="size-3.5" />
        </Link>
      </div>
      {demoMode && <p className="px-3 pb-2 text-xs text-muted-foreground">{DEMO_CLIP.credit}</p>}
    </section>
  );
}
