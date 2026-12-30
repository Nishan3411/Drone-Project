import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
  ChevronDown,
  Cpu,
  Film,
  Loader2,
  LocateFixed,
  MapPin,
  Pause,
  Play,
  ScanSearch,
  ShieldCheck,
  Square,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link } from "@tanstack/react-router";
import { StatusBadge } from "@/components/aegis/primitives";
import { useMission } from "@/lib/mission-store";
import {
  PRESENT_DETECT_EVENT,
  PRESENT_DETECT_FAILED_EVENT,
  PRESENT_DETECTED_EVENT,
} from "@/lib/presenter-bus";
import { useAuth } from "@/lib/auth-context";
import type { RescueLocation } from "@/lib/mission-types";
import { rescueDetectionService } from "@/services/api/rescue-detection-service";
import { ApiError } from "@/services/api/api-client";
import { cn } from "@/lib/utils";
import {
  assessNeeds,
  PAYLOAD_LABEL,
  PRIORITY_LABEL,
  waterAroundBox,
  waterOnGround,
  type NeedsAssessment,
} from "./needs-assessment";
import { estimateGroundPosition } from "./georeference";
import { acceptedImageTypes, acceptedVideoTypes, rescueDetectionConfig } from "./config";
import { CentroidTracker } from "./tracker";
import type {
  PixelBox,
  RawModelDetection,
  RescueDetection,
  RescueSource,
  VerificationStatus,
} from "./types";
import { detectRelevantObjects, detectorModelInfo } from "./yolo-detector";
import { DEMO_CLIP, REAL_CLIP, type FloodClip } from "@/lib/demo-footage";
import { cameraErrorMessage, validateMediaFile } from "./media-validation";

const MIN_REASON_LENGTH = 15;

const activityLabel = {
  movement_detected: "Moving",
  stationary: "Not moving",
  no_track_available: "Seen in one frame",
};

/**
 * A small square JPEG of one person, cut from the frame with some of their surroundings, so
 * responders can see who and what they are looking for. Not used to identify anyone.
 */
function cropPerson(
  media: CanvasImageSource,
  frame: { width: number; height: number },
  box: PixelBox,
): string | undefined {
  try {
    const side = Math.min(Math.max(box.width, box.height) * 1.8, frame.width, frame.height);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const sx = Math.min(Math.max(0, cx - side / 2), frame.width - side);
    const sy = Math.min(Math.max(0, cy - side / 2), frame.height - side);
    const px = Math.round(Math.min(160, Math.max(112, side)));
    const out = document.createElement("canvas");
    out.width = px;
    out.height = px;
    const ctx = out.getContext("2d");
    if (!ctx) return undefined;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(media, sx, sy, side, side, 0, 0, px, px);
    return out.toDataURL("image/jpeg", 0.82);
  } catch {
    return undefined;
  }
}

function simulatedLocation(trackId: string): RescueLocation {
  const n = Number(trackId.replace(/\D/g, "")) || 1;
  return {
    // Inside the demo mission area, near the briefed target, so the map and ETA make sense.
    lat: 23.0225 + n * 0.00012,
    lng: 72.5714 + n * 0.00009,
    accuracyMeters: null,
    timestamp: new Date().toISOString(),
    source: "simulated",
    operatorConfirmed: false,
  };
}

type CapturedPosition = {
  lat: number;
  lng: number;
  accuracy: number;
  capturedAt: string;
  photo: string;
  source: "device_gps" | "operator_selected";
  operatorConfirmed: boolean;
};

export function RescueDetectionStudio() {
  const {
    mission,
    demoMode,
    telemetry,
    upsertRescueDetection,
    recordRescueDecision,
    confirmRescueTarget,
  } = useMission();
  // Latest drone pose, read when a person's ground position is estimated.
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;
  const assessmentsRef = useRef(new Map<string, NeedsAssessment>());
  const [assessments, setAssessments] = useState(new Map<string, NeedsAssessment>());
  const clipRef = useRef<{ start: number; end: number } | null>(null);
  const [videoCredit, setVideoCredit] = useState<string>();
  const [frozen, setFrozen] = useState(false);
  /** A video is loaded and showing its first frame, waiting for "Scan for people". */
  const [ready, setReady] = useState(false);
  const [photos, setPhotos] = useState(new Map<string, string>());
  const loadIdRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [justifying, setJustifying] = useState<string>();
  const [justification, setJustification] = useState("");
  const { user } = useAuth();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const trackerRef = useRef(new CentroidTracker());
  const animationRef = useRef<number | undefined>(undefined);
  const streamRef = useRef<MediaStream | undefined>(undefined);
  const objectUrlRef = useRef<string | undefined>(undefined);
  const inferenceBusy = useRef(false);
  const frame = useRef(0);
  const lastInferenceAt = useRef(0);
  const detectionsRef = useRef<RescueDetection[]>([]);
  const decisionsRef = useRef(new Map<string, VerificationStatus>());
  const sourceRef = useRef<RescueSource | undefined>(undefined);
  const [detections, setDetections] = useState<RescueDetection[]>([]);
  const [source, setSource] = useState<RescueSource>();
  const [status, setStatus] = useState("Choose a video, image or camera to scan.");
  const [modelState, setModelState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState<string>();
  const [confirmedTargetIds, setConfirmedTargetIds] = useState<string[]>([]);
  const [capturedPosition, setCapturedPosition] = useState<CapturedPosition>();
  const [locating, setLocating] = useState(false);
  const [rawPredictions, setRawPredictions] = useState<RawModelDetection[]>([]);
  const [metrics, setMetrics] = useState({ inferenceMs: 0, fps: 0 });

  const locationFor = useCallback(
    (detection: RescueDetection): RescueLocation | null => {
      if (capturedPosition)
        return {
          lat: capturedPosition.lat,
          lng: capturedPosition.lng,
          accuracyMeters:
            capturedPosition.source === "device_gps" ? capturedPosition.accuracy : null,
          timestamp: capturedPosition.capturedAt,
          source: capturedPosition.source,
          operatorConfirmed: capturedPosition.operatorConfirmed,
        };
      if (!demoMode) return null;
      // Demo: estimate where the person is on the ground from the (simulated) drone's position,
      // height, heading and camera angle, so every person gets their own map position.
      const canvas = canvasRef.current;
      if (!canvas?.width || !canvas.height) return simulatedLocation(detection.trackId);
      const pose = telemetryRef.current;
      const estimate = estimateGroundPosition(
        detection.bbox,
        { width: canvas.width, height: canvas.height },
        { lat: pose.lat, lng: pose.lng, altitude: pose.altitude, heading: pose.heading },
      );
      return {
        lat: estimate.lat,
        lng: estimate.lng,
        accuracyMeters: estimate.accuracyMeters,
        timestamp: new Date().toISOString(),
        source: "simulated",
        operatorConfirmed: false,
      };
    },
    [capturedPosition, demoMode],
  );

  const captureLocationAndPhoto = async () => {
    const canvas = canvasRef.current;
    if (!source || !canvas || canvas.width === 0 || canvas.height === 0) {
      setError("Start the camera first, then capture your photo and location.");
      return;
    }
    if (!("geolocation" in navigator)) {
      setError("Location is not supported by this browser.");
      return;
    }

    setError(undefined);
    setLocating(true);
    const photo = canvas.toDataURL("image/jpeg", 0.9);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCapturedPosition({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          capturedAt: new Date(position.timestamp).toISOString(),
          photo,
          source: "device_gps",
          operatorConfirmed: false,
        });
        setStatus("Photo and device location captured successfully.");
        setLocating(false);
      },
      (cause) => {
        setError(
          cause.code === cause.PERMISSION_DENIED
            ? "Location permission denied. Allow location access in the browser and try again."
            : "Your laptop could not provide a location. Turn on Windows Location Services and retry.",
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };

  const drawBoxes = useCallback(
    (ctx: CanvasRenderingContext2D, items: RescueDetection[], reveal = 1) => {
      // Scale with the source resolution so labels stay legible after the frame is shrunk to fit.
      const fontPx = Math.max(15, Math.round(ctx.canvas.width / 55));
      const labelHeight = Math.round(fontPx * 1.6);
      ctx.lineWidth = Math.max(3, Math.round(fontPx / 5));
      ctx.font = `600 ${fontPx}px ui-monospace, monospace`;
      for (const detection of items) {
        const box = detection.bbox;
        // reveal < 1 grows the box out from its centre (draw-in animation); labels appear at the end.
        const width = box.width * reveal;
        const height = box.height * reveal;
        const x = box.x + (box.width - width) / 2;
        const y = box.y + (box.height - height) / 2;
        const color = detection.objectType === "person" ? "#22d3ee" : "#f59e0b";
        const className = detection.className.toLowerCase();
        const track = detection.trackId.toLowerCase();
        // Track ids already start with the class name ("person #01"); don't print it twice.
        const subject = track.startsWith(className) ? track : `${className} ${track}`;
        const named = detection.needsReview
          ? `Possible ${subject}`
          : subject.charAt(0).toUpperCase() + subject.slice(1);
        const label = `${named} · ${(detection.confidence * 100).toFixed(1)}%`;
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.strokeRect(x, y, width, height);
        if (reveal < 1) continue;
        const labelWidth = ctx.measureText(label).width + fontPx;
        const labelTop = Math.max(0, y - labelHeight);
        ctx.fillRect(x, labelTop, labelWidth, labelHeight);
        ctx.fillStyle = "#07131a";
        ctx.fillText(label, x + fontPx / 2, labelTop + labelHeight * 0.72);
      }
    },
    [],
  );

  const analyzeCanvas = useCallback(
    async (activeSource: RescueSource, frameCanvas?: HTMLCanvasElement) => {
      // Analyse a clean copy of the frame: the display canvas also carries the drawn boxes.
      const canvas = frameCanvas ?? canvasRef.current;
      if (!canvas || inferenceBusy.current) return;
      inferenceBusy.current = true;
      setModelState((current) => (current === "idle" ? "loading" : current));
      setStatus((current) =>
        current.startsWith("Loading") || current.startsWith("Scanning")
          ? current
          : "Loading the AI model (first time only)…",
      );
      try {
        const started = window.performance.now();
        const raw = await detectRelevantObjects(canvas);
        const inferenceMs = window.performance.now() - started;
        setMetrics({ inferenceMs, fps: inferenceMs > 0 ? 1000 / inferenceMs : 0 });
        setRawPredictions(raw);
        setModelState("ready");
        const next = trackerRef.current
          .update(raw, activeSource, `${activeSource}-${frame.current}`)
          .map((detection) => ({
            ...detection,
            status: decisionsRef.current.get(detection.detectionId) ?? detection.status,
          }));
        // What help does each person need? Judged from the same clean frame the AI saw.
        const people = next.filter((item) => item.objectType === "person");
        if (people.length) {
          const pixels = canvas
            .getContext("2d", { willReadFrequently: true })
            ?.getImageData(0, 0, canvas.width, canvas.height).data;
          if (pixels) {
            const map = new Map(assessmentsRef.current);
            for (const person of people) {
              const stationarySec =
                person.activity === "stationary"
                  ? (Date.parse(person.lastSeen) - Date.parse(person.firstSeen)) / 1000
                  : 0;
              map.set(
                person.detectionId,
                assessNeeds({
                  box: person.bbox,
                  others: people.filter((other) => other !== person).map((other) => other.bbox),
                  waterFraction: waterAroundBox(pixels, canvas.width, canvas.height, person.bbox),
                  groundWaterFraction: waterOnGround(
                    pixels,
                    canvas.width,
                    canvas.height,
                    person.bbox,
                  ),
                  stationarySec,
                }),
              );
            }
            assessmentsRef.current = map;
            setAssessments(map);
          }
        }
        detectionsRef.current = next;
        setDetections(next);
        const peopleSeen = next.filter((item) => item.objectType === "person").length;
        setStatus(
          next.length
            ? `Scanning · ${peopleSeen} ${peopleSeen === 1 ? "person" : "people"}${
                next.length > peopleSeen ? ` and ${next.length - peopleSeen} animal(s)` : ""
              } in view. Confirm each one on the right.`
            : "AI analysis completed: no supported object detected.",
        );
        for (const detection of next) {
          const location = locationFor(detection);
          if (!location) {
            setStatus(
              "Live mode: capture a device or drone GPS location before sending detections.",
            );
            continue;
          }
          upsertRescueDetection(detection, location);
          if (detection.status === "awaiting_verification") {
            void rescueDetectionService
              .ingest(mission.id, detection, location)
              .catch(() => undefined);
          }
        }
      } catch (cause) {
        setModelState("error");
        setError(
          `AI_INFERENCE_FAILED: ${cause instanceof Error ? cause.message : "Inference failed"}`,
        );
        setStatus("AI model unavailable — no detection conclusion was produced.");
      } finally {
        inferenceBusy.current = false;
      }
    },
    [locationFor, mission.id, upsertRescueDetection],
  );

  const renderLoop = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2 || video.paused || video.ended) return;
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    // Bundled sample: loop the part of the clip that shows the people in the water.
    const clip = clipRef.current;
    if (clip && video.currentTime >= clip.end) video.currentTime = clip.start;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    frame.current += 1;
    const sampleInterval =
      1000 /
      (sourceRef.current === "video"
        ? rescueDetectionConfig.videoSampleFps
        : Math.max(1, 30 / rescueDetectionConfig.frameSkip));
    if (
      window.performance.now() - lastInferenceAt.current >= sampleInterval &&
      sourceRef.current &&
      !inferenceBusy.current
    ) {
      lastInferenceAt.current = window.performance.now();
      const snapshot = document.createElement("canvas");
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      snapshot.getContext("2d")?.drawImage(canvas, 0, 0);
      void analyzeCanvas(sourceRef.current, snapshot);
    }
    drawBoxes(ctx, detectionsRef.current);
    animationRef.current = requestAnimationFrame(renderLoop);
  }, [analyzeCanvas, drawBoxes]);

  const stop = useCallback(() => {
    setReady(false);
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = undefined;
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
      videoRef.current.removeAttribute("src");
    }
    setSource(undefined);
    sourceRef.current = undefined;
    clipRef.current = null;
    setVideoCredit(undefined);
    setFrozen(false);
    setStatus("Stopped. Choose a video, image or camera to scan.");
  }, []);

  useEffect(
    () => () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    },
    [],
  );

  const startCamera = async () => {
    loadIdRef.current += 1;
    stop();
    trackerRef.current.reset();
    decisionsRef.current.clear();
    detectionsRef.current = [];
    setDetections([]);
    setError(undefined);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();
      setSource("webcam");
      sourceRef.current = "webcam";
      setStatus("Camera on. Scanning for people…");
      animationRef.current = requestAnimationFrame(renderLoop);
    } catch (cause) {
      setError(cameraErrorMessage(cause));
    }
  };

  // One-click demo: real AI analysis of a bundled flood clip, no camera or upload needed.
  // With autoplay off the clip waits on its first frame for "Scan for people".
  const loadSample = async (autoplay = true, clip: FloodClip = DEMO_CLIP) => {
    setError(undefined);
    try {
      const response = await fetch(clip.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      await loadFile(
        new File([blob], clip.url.split("/").at(-1)!, {
          type: clip.url.endsWith(".mp4") ? "video/mp4" : "video/webm",
        }),
        clip,
        autoplay,
      );
    } catch {
      setError("The flood video could not be loaded. Upload an image or video instead.");
    }
  };

  /** Bundled clips loop. The end can arrive before the loop above has seen it. */
  const onVideoEnded = () => {
    const video = videoRef.current;
    const clip = clipRef.current;
    if (!video || !clip) return stop();
    video.currentTime = clip.start;
    void video.play().then(() => {
      animationRef.current = requestAnimationFrame(renderLoop);
    });
  };

  /** The one main action: start scanning the loaded video, or load the flood video and scan it. */
  const startScan = async () => {
    const video = videoRef.current;
    if (sourceRef.current === "video" && video?.currentSrc && video.paused) {
      setReady(false);
      setFrozen(false);
      setError(undefined);
      await video.play();
      setStatus("Scanning the video for people…");
      animationRef.current = requestAnimationFrame(renderLoop);
      return;
    }
    if (sourceRef.current === "video" && video && !video.paused) return;
    await loadSample(true);
  };

  /** Freeze the video on the current frame so the operator can review each person calmly. */
  const toggleFreeze = async () => {
    const video = videoRef.current;
    if (!video || sourceRef.current !== "video") return;
    if (!video.paused) {
      video.pause();
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      setFrozen(true);
      setStatus("Paused so you can check each person calmly. Resume to keep scanning.");
      return;
    }
    setReady(false);
    await video.play();
    setFrozen(false);
    setStatus("Scanning the video for people…");
    animationRef.current = requestAnimationFrame(renderLoop);
  };

  const loadFile = async (file: File, clip?: FloodClip, autoplay = true) => {
    // A newer load (or the guided demo) wins; an older one stops at its next await.
    const loadId = ++loadIdRef.current;
    const current = () => loadId === loadIdRef.current;
    setError(undefined);
    const validationError = validateMediaFile(file);
    if (validationError) return setError(validationError);
    const image = acceptedImageTypes.has(file.type);
    const video = acceptedVideoTypes.has(file.type);
    if (!image && !video)
      return setError("Unsupported file. Use JPG, JPEG, PNG, MP4, WebM, OGG, or MOV.");
    stop();
    trackerRef.current.reset();
    decisionsRef.current.clear();
    detectionsRef.current = [];
    setDetections([]);
    frame.current = 0;
    assessmentsRef.current = new Map();
    setAssessments(new Map());
    setConfirmedTargetIds([]);
    setPhotos(new Map());
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = URL.createObjectURL(file);
    if (image) {
      const element = imageRef.current!;
      element.src = objectUrlRef.current;
      await element.decode();
      if (!current()) return;
      if (element.naturalWidth * element.naturalHeight > rescueDetectionConfig.maxImagePixels)
        return setError("UNSUPPORTED_MEDIA: image dimensions exceed the safe limit.");
      const canvas = canvasRef.current!;
      canvas.width = element.naturalWidth;
      canvas.height = element.naturalHeight;
      canvas.getContext("2d")?.drawImage(element, 0, 0);
      setSource("image");
      sourceRef.current = "image";
      await analyzeCanvas("image");
      const ctx = canvas.getContext("2d");
      if (ctx) {
        // Boxes draw themselves onto the still image over ~450 ms.
        const started = performance.now();
        const step = (now: number) => {
          const t = Math.min(1, (now - started) / 450);
          const eased = 1 - (1 - t) ** 3;
          ctx.drawImage(element, 0, 0);
          drawBoxes(ctx, detectionsRef.current, t >= 1 ? 1 : eased);
          if (t < 1) requestAnimationFrame(step);
        };
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
          drawBoxes(ctx, detectionsRef.current);
        else requestAnimationFrame(step);
      }
    } else {
      const element = videoRef.current!;
      element.src = objectUrlRef.current;
      await new Promise<void>((resolve, reject) => {
        element.addEventListener("loadedmetadata", () => resolve(), { once: true });
        element.addEventListener(
          "error",
          () => (current() ? reject(new Error("VIDEO_PROCESSING_FAILED")) : resolve()),
          { once: true },
        );
      });
      if (!current()) return;
      if (
        !Number.isFinite(element.duration) ||
        element.duration > rescueDetectionConfig.maxVideoDurationSec
      )
        return setError("UNSUPPORTED_MEDIA: video duration exceeds 5 minutes.");
      clipRef.current = clip
        ? { start: clip.start, end: Math.min(clip.end, element.duration) }
        : null;
      setVideoCredit(clip?.credit);
      setFrozen(false);
      if (clip && Math.abs(element.currentTime - clip.start) > 0.05) {
        const seeked = new Promise<void>((resolve) =>
          element.addEventListener("seeked", () => resolve(), { once: true }),
        );
        element.currentTime = clip.start;
        await seeked;
        if (!current()) return;
      }
      setSource("video");
      sourceRef.current = "video";
      if (!autoplay) {
        // Show the first frame and wait for the operator.
        const canvas = canvasRef.current;
        if (canvas && element.videoWidth) {
          canvas.width = element.videoWidth;
          canvas.height = element.videoHeight;
          canvas.getContext("2d")?.drawImage(element, 0, 0);
        }
        setReady(true);
        setStatus("Flood video ready. Press Scan for people to start the AI.");
        return;
      }
      await element.play();
      if (!current()) return;
      setReady(false);
      setStatus("Scanning the video for people…");
      animationRef.current = requestAnimationFrame(renderLoop);
    }
  };

  // Demo: have the flood video ready the moment the page opens.
  useEffect(() => {
    if (demoMode && !sourceRef.current) void loadSample(false);
    // Only on first open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verify = async (
    detection: RescueDetection,
    decision: Exclude<VerificationStatus, "awaiting_verification">,
    operatorReason?: string,
  ): Promise<string | undefined> => {
    const assessment = assessmentsRef.current.get(detection.detectionId);
    if (
      decision === "confirmed_person" &&
      detection.needsReview &&
      (operatorReason?.trim().length ?? 0) < MIN_REASON_LENGTH
    ) {
      setError(
        `Low AI confidence: describe what you can see (at least ${MIN_REASON_LENGTH} characters) to confirm this person.`,
      );
      return undefined;
    }
    decisionsRef.current.set(detection.detectionId, decision);
    recordRescueDecision(detection, decision);
    setDetections((items) =>
      items.map((item) =>
        item.detectionId === detection.detectionId ? { ...item, status: decision } : item,
      ),
    );
    detectionsRef.current = detectionsRef.current.map((item) =>
      item.detectionId === detection.detectionId ? { ...item, status: decision } : item,
    );
    const location = locationFor(detection);
    if (!location) {
      setError("Live mode requires a confirmed camera-device or drone GNSS location.");
      return undefined;
    }
    const baseReason =
      decision === "confirmed_person"
        ? operatorReason?.trim() ||
          "Operator confirmed a visible person from the current AI media evidence."
        : decision === "needs_inspection"
          ? "Operator requested additional inspection of the current AI media evidence."
          : "Operator rejected the current AI media evidence as a false detection.";
    const reason = (
      assessment && decision === "confirmed_person"
        ? `${baseReason} AI needs assessment: ${assessment.label}; suggested ${PAYLOAD_LABEL[assessment.payloadKind]}.`
        : baseReason
    ).slice(0, 500);
    // Snapshot of the person for the rescue team, cut from the frame the operator is looking at.
    const canvas = canvasRef.current;
    const media = sourceRef.current === "image" ? imageRef.current : videoRef.current;
    const photo =
      decision === "confirmed_person" && detection.objectType === "person" && canvas && media
        ? cropPerson(media, { width: canvas.width, height: canvas.height }, detection.bbox)
        : undefined;
    if (photo) setPhotos((current) => new Map(current).set(detection.detectionId, photo));
    let rescueId: string | undefined;
    try {
      const saved = await rescueDetectionService.verify(
        detection.detectionId,
        decision,
        location,
        reason,
        {
          snapshot: photo,
          assessment: decision === "confirmed_person" ? assessment : undefined,
        },
      );
      rescueId = saved.data.detection.rescueId;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        // The server refused (e.g. missing justification): do not pretend it was confirmed.
        setError(cause.message);
        return undefined;
      }
      setError("Backend unavailable. Decision is shown locally but was not persisted.");
    }
    if (decision === "confirmed_person" && detection.objectType === "person") {
      const targetId = confirmRescueTarget(detection, location, assessment, photo, rescueId);
      setConfirmedTargetIds((ids) => (ids.includes(targetId) ? ids : [...ids, targetId]));
      return targetId;
    }
    return undefined;
  };

  // Guided demo: scan the flood clip until the AI sees people in danger, freeze on that frame,
  // then confirm each of them (most urgent first), exactly as an operator would.
  const presentRef = useRef<() => Promise<void>>(async () => undefined);
  presentRef.current = async () => {
    const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
    const inDangerNow = () =>
      detectionsRef.current.filter(
        (item) =>
          item.objectType === "person" &&
          (assessmentsRef.current.get(item.detectionId)?.priority ?? 3) <= 2,
      );
    await startScan();
    const deadline = Date.now() + 25_000;
    let bestCount = 0;
    while (Date.now() < deadline) {
      await sleep(400);
      const count = inDangerNow().length;
      bestCount = Math.max(bestCount, count);
      if (count >= 2) break;
    }
    if (videoRef.current && !videoRef.current.paused) await toggleFreeze();
    await sleep(800); // let an inference already in flight settle on the frozen frame
    const byUrgency = (a: RescueDetection, b: RescueDetection) =>
      (assessmentsRef.current.get(a.detectionId)?.priority ?? 3) -
        (assessmentsRef.current.get(b.detectionId)?.priority ?? 3) || b.confidence - a.confidence;
    const candidates = (inDangerNow().length ? inDangerNow() : detectionsRef.current)
      .filter((item) => item.objectType === "person")
      .sort(byUrgency);
    // One box per person: skip a box whose centre sits inside one already chosen.
    const chosen: RescueDetection[] = [];
    for (const person of candidates) {
      const cx = person.bbox.x + person.bbox.width / 2;
      const cy = person.bbox.y + person.bbox.height / 2;
      const inside = chosen.some(
        (c) =>
          cx >= c.bbox.x &&
          cx <= c.bbox.x + c.bbox.width &&
          cy >= c.bbox.y &&
          cy <= c.bbox.y + c.bbox.height,
      );
      if (!inside) chosen.push(person);
    }
    const people = chosen.slice(0, 3);
    if (!people.length) {
      window.dispatchEvent(new Event(PRESENT_DETECT_FAILED_EVENT));
      return;
    }
    window.dispatchEvent(
      new CustomEvent(PRESENT_DETECTED_EVENT, { detail: { count: people.length } }),
    );
    await sleep(4000);
    for (const person of people) {
      const assessment = assessmentsRef.current.get(person.detectionId);
      const reason = person.needsReview
        ? `Operator checked the frozen frame: a person ${
            assessment?.situation === "in_water" ? "stranded in the flood water" : "is visible"
          }, partly hidden, so AI confidence is low.`
        : undefined;
      await verify(person, "confirmed_person", reason);
      await sleep(1500);
    }
  };
  useEffect(() => {
    const run = () => void presentRef.current();
    window.addEventListener(PRESENT_DETECT_EVENT, run);
    return () => window.removeEventListener(PRESENT_DETECT_EVENT, run);
  }, []);

  const persons = detections.filter((item) => item.objectType === "person").length;
  const inDanger = detections.filter(
    (item) =>
      item.objectType === "person" && (assessments.get(item.detectionId)?.priority ?? 3) <= 2,
  ).length;
  const animals = detections.length - persons;
  const scanning = source === "video" && !ready && !frozen;
  const modelLabel =
    modelState === "ready"
      ? "Model ready"
      : modelState === "loading"
        ? "Loading model"
        : modelState === "error"
          ? "Model error"
          : "Model loads on first scan";

  const primary =
    source === "video" ? (
      ready ? (
        <Button size="lg" onClick={() => void startScan()}>
          <ScanSearch /> Scan for people
        </Button>
      ) : frozen ? (
        <Button size="lg" onClick={() => void toggleFreeze()}>
          <Play /> Resume scanning
        </Button>
      ) : (
        <Button size="lg" variant="secondary" onClick={() => void toggleFreeze()}>
          <Pause /> Pause to review
        </Button>
      )
    ) : null;

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-label="Upload an image or video to scan"
        accept="image/jpeg,image/png,video/mp4,video/webm,video/ogg,video/quicktime"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void loadFile(file);
          event.target.value = "";
        }}
      />

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">AI detection</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            The AI looks for people in the scout drone&apos;s video and suggests what each one
            needs. You confirm every person before any help is sent.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-3 text-xs text-muted-foreground"
            title={`${detectorModelInfo.modelId} · ${detectorModelInfo.format} · runs in this browser`}
          >
            {modelState === "loading" ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Cpu
                className={cn(
                  "size-3.5",
                  modelState === "ready" && "text-success",
                  modelState === "error" && "text-destructive",
                )}
              />
            )}
            <span className="font-medium text-foreground">{modelLabel}</span>
            <span className="hidden sm:inline">
              {detectorModelInfo.architecture} · on this device
              {modelState === "ready" && metrics.fps > 0
                ? ` · ${metrics.inferenceMs.toFixed(0)} ms per frame`
                : ""}
            </span>
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                {source === "webcam" ? <Camera /> : source === "image" ? <Upload /> : <Film />}
                Change source <ChevronDown className="opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem onSelect={() => void loadSample(false)}>
                <Film /> Demo flood video (AI-generated)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void loadSample(false, REAL_CLIP)}>
                <Film /> Real rescue video (Air Force)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void startCamera()}>
                <Camera /> Live camera
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                <Upload /> Upload an image or video…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!source || locating}
                onSelect={() => void captureLocationAndPhoto()}
              >
                <LocateFixed />
                {capturedPosition ? "Refresh my location + photo" : "Use my location + photo"}
              </DropdownMenuItem>
              {source && (
                <DropdownMenuItem onSelect={() => stop()}>
                  <Square /> Stop
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {confirmedTargetIds.length > 0 && (
        <div
          role="status"
          className="animate-enter flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success/40 bg-success/10 px-4 py-3 text-sm"
        >
          <span className="text-foreground">
            <strong className="text-success">
              {confirmedTargetIds.length} {confirmedTargetIds.length === 1 ? "person" : "people"}{" "}
              confirmed
            </strong>{" "}
            ({confirmedTargetIds.join(", ")}).{" "}
            {confirmedTargetIds.length > 1
              ? "Rescue alerts were raised, most urgent first."
              : "A rescue alert was raised for the response team."}
          </span>
          <Link
            to="/alerts"
            search={{ target: confirmedTargetIds[0] }}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Plan their rescue <ArrowRight className="size-4" />
          </Link>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section className="panel self-start overflow-hidden" aria-label="Video being scanned">
          <div className="relative aspect-video max-h-[68vh] bg-black">
            <video ref={videoRef} className="hidden" muted playsInline onEnded={onVideoEnded} />
            <img ref={imageRef} className="hidden" alt="Uploaded detection source" />
            <canvas ref={canvasRef} className="absolute inset-0 size-full object-contain" />

            {!source && (
              <div className="absolute inset-0 grid place-items-center p-6">
                <div className="w-full max-w-xl text-center text-white">
                  <ScanSearch className="mx-auto mb-3 size-10 text-white/70" />
                  <h2 className="text-xl font-semibold">What should the AI scan?</h2>
                  <p className="mt-1 text-sm text-white/70">
                    Video and camera stay in this browser. No face recognition.
                  </p>
                  <div className="mt-5 grid gap-2 sm:grid-cols-3">
                    <Button size="lg" onClick={() => void loadSample(true)}>
                      <Film /> Try flood video
                    </Button>
                    <Button size="lg" variant="secondary" onClick={() => void startCamera()}>
                      <Camera /> Live camera
                    </Button>
                    <Button
                      size="lg"
                      variant="secondary"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload /> Upload file
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {ready && (
              <div className="absolute inset-0 grid place-items-center bg-black/35">
                <button
                  type="button"
                  onClick={() => void startScan()}
                  className="group flex flex-col items-center gap-3 rounded-2xl px-8 py-6 text-white"
                >
                  <span className="grid size-20 place-items-center rounded-full bg-primary text-primary-foreground shadow-[var(--shadow-float)] transition-transform group-hover:scale-105">
                    <ScanSearch className="size-9" />
                  </span>
                  <span className="text-xl font-semibold drop-shadow">Scan for people</span>
                  <span className="text-sm text-white/80 drop-shadow">
                    The detection AI runs live on this device
                  </span>
                </button>
              </div>
            )}

            {frozen && (
              <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-white">
                <Pause className="size-3.5" /> Paused for review
              </span>
            )}
            {scanning && (
              <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-white">
                <span className="size-2 rounded-full bg-destructive animate-[pulse-live_2s_ease-in-out_infinite]" />
                Scanning
              </span>
            )}
            {videoCredit && (
              <span className="absolute bottom-3 right-3 max-w-[60%] rounded-md max-sm:hidden bg-black/65 px-2 py-1 text-xs text-white/85">
                {videoCredit}
              </span>
            )}
          </div>
          {videoCredit && (
            <p className="px-4 pt-2 text-xs text-muted-foreground sm:hidden">{videoCredit}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
            <p className="min-w-0 flex-1 text-sm text-muted-foreground" aria-live="polite">
              {status}
            </p>
            {primary}
          </div>
        </section>

        <aside className="space-y-3" aria-label="What the AI found">
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "People", value: persons, tone: "text-foreground" },
              {
                label: "In danger",
                value: inDanger,
                tone: inDanger ? "text-destructive" : "text-foreground",
              },
              { label: "Animals", value: animals, tone: "text-foreground" },
            ].map((tile) => (
              <div key={tile.label} className="panel px-3 py-2.5">
                <div className={cn("num text-2xl font-semibold leading-none", tile.tone)}>
                  {tile.value}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">{tile.label}</div>
              </div>
            ))}
          </div>

          {detections.length === 0 ? (
            <div className="panel px-4 py-8 text-center text-sm text-muted-foreground">
              {modelState === "loading" ? (
                <>
                  <Loader2 className="mx-auto mb-2 size-5 animate-spin" />
                  Loading the AI model. This takes a few seconds the first time.
                </>
              ) : source ? (
                "No people or animals detected yet."
              ) : (
                "People the AI finds will appear here for you to confirm."
              )}
            </div>
          ) : (
            detections.map((detection) => {
              const location = locationFor(detection);
              const assessment = assessments.get(detection.detectionId);
              const photo = photos.get(detection.detectionId);
              const isPerson = detection.objectType === "person";
              const decided = detection.status !== "awaiting_verification";
              return (
                <article
                  key={detection.detectionId}
                  className={cn(
                    "panel animate-arrive space-y-3 p-3",
                    detection.status === "confirmed_person" && "border-success/45",
                    detection.status === "false_detection" && "opacity-60",
                  )}
                >
                  <div className="flex items-start gap-3">
                    {photo ? (
                      <img
                        src={photo}
                        alt={`Snapshot of ${detection.trackId}`}
                        className="size-12 shrink-0 rounded-lg object-cover ring-2 ring-success"
                      />
                    ) : (
                      <span
                        className={cn(
                          "grid size-12 shrink-0 place-items-center rounded-lg bg-elevated",
                          isPerson && (assessment?.priority ?? 3) <= 2
                            ? "text-destructive"
                            : "text-muted-foreground",
                        )}
                      >
                        <ScanSearch className="size-5" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold">
                          {detection.needsReview ? "Possible " : ""}
                          {detection.needsReview
                            ? detection.className
                            : detection.className.charAt(0).toUpperCase() +
                              detection.className.slice(1)}{" "}
                          · {(detection.confidence * 100).toFixed(1)}% AI confidence
                        </h3>
                        <StatusBadge
                          tone={
                            detection.status === "confirmed_person"
                              ? "success"
                              : decided
                                ? "neutral"
                                : detection.needsReview
                                  ? "warning"
                                  : "neutral"
                          }
                        >
                          {detection.status === "confirmed_person"
                            ? "Confirmed"
                            : detection.status === "false_detection"
                              ? "Not a person"
                              : detection.status === "needs_inspection"
                                ? "Closer look"
                                : detection.needsReview
                                  ? "Check carefully"
                                  : "Needs your check"}
                        </StatusBadge>
                      </div>
                      <p className="num text-xs text-muted-foreground">
                        {detection.trackId} · {activityLabel[detection.activity]} ·{" "}
                        {detection.frameCount} frame{detection.frameCount === 1 ? "" : "s"}
                      </p>
                    </div>
                  </div>

                  {rescueDetectionConfig.debug && (
                    <div className="num text-xs text-muted-foreground">
                      Model class #{detection.classId} → {detection.className} ·{" "}
                      {detection.modelName} {detection.modelVersion}
                    </div>
                  )}

                  {assessment && isPerson && <NeedsCard assessment={assessment} />}

                  <div className="flex items-start gap-2 text-xs text-muted-foreground">
                    <MapPin className="mt-0.5 size-3.5 shrink-0" />
                    {location ? (
                      <span>
                        <span className="num text-foreground">
                          {location.lat.toFixed(6)}, {location.lng.toFixed(6)}
                        </span>
                        {location.accuracyMeters != null &&
                          ` ±${Math.round(location.accuracyMeters)} m`}
                        <br />
                        {capturedPosition
                          ? `Camera device location${location.operatorConfirmed ? ", confirmed" : ", not confirmed yet"}`
                          : "Estimated from the drone camera (simulated drone)"}
                      </span>
                    ) : (
                      <span>
                        No location yet. Use your location + photo (Change source menu) before
                        confirming.
                      </span>
                    )}
                  </div>

                  {!decided && (
                    <div className="space-y-2">
                      {isPerson && !detection.needsReview && (
                        <Button
                          className="w-full"
                          disabled={!location}
                          onClick={() => void verify(detection, "confirmed_person")}
                        >
                          <ShieldCheck /> Confirm person
                        </Button>
                      )}
                      {isPerson &&
                        detection.needsReview &&
                        (justifying === detection.detectionId ? (
                          <div className="space-y-2 rounded-lg border border-warning/40 p-2">
                            <label className="block text-xs font-medium text-foreground">
                              The AI is unsure. What do you see?
                              <textarea
                                value={justification}
                                onChange={(event) => setJustification(event.target.value)}
                                placeholder="e.g. Person clearly visible on the roof of a submerged car"
                                className="mt-1 min-h-16 w-full rounded-md border border-input bg-background p-2 text-sm font-normal text-foreground"
                              />
                            </label>
                            <Button
                              className="w-full"
                              disabled={
                                !location || justification.trim().length < MIN_REASON_LENGTH
                              }
                              onClick={() =>
                                void verify(detection, "confirmed_person", justification).then(
                                  (id) => {
                                    if (id) {
                                      setJustifying(undefined);
                                      setJustification("");
                                    }
                                  },
                                )
                              }
                            >
                              <ShieldCheck /> Confirm with this reason
                            </Button>
                          </div>
                        ) : (
                          <Button
                            className="w-full"
                            onClick={() => {
                              setJustifying(detection.detectionId);
                              setJustification("");
                            }}
                          >
                            <ShieldCheck /> Confirm person (reason required)
                          </Button>
                        ))}
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void verify(detection, "needs_inspection")}
                        >
                          Needs a closer look
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void verify(detection, "false_detection")}
                        >
                          Not a person
                        </Button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}

          {rescueDetectionConfig.debug && (
            <details className="panel p-3 text-xs">
              <summary className="font-semibold text-primary">
                Raw model output ({rawPredictions.length})
              </summary>
              <div className="mt-2 grid gap-1 text-muted-foreground">
                <div>
                  {detectorModelInfo.modelId} · {detectorModelInfo.format} ·{" "}
                  {detectorModelInfo.dataset}
                </div>
                {rawPredictions.map((prediction, index) => (
                  <code
                    key={`${prediction.classId}-${index}`}
                    className="block whitespace-pre-wrap"
                  >
                    {JSON.stringify({
                      classId: prediction.classId,
                      className: prediction.className,
                      confidence: Number(prediction.confidence.toFixed(4)),
                      bbox: prediction.bbox,
                    })}
                  </code>
                ))}
              </div>
            </details>
          )}
        </aside>
      </div>

      {capturedPosition && (
        <section
          aria-label="Your location"
          className="panel grid gap-4 p-4 md:grid-cols-[10rem_1fr]"
        >
          <img
            src={capturedPosition.photo}
            alt="Photo taken with your location"
            className="h-28 w-40 rounded-lg border border-border object-cover"
          />
          <div className="space-y-2 text-sm">
            <div className="flex items-center gap-2 font-semibold">
              <MapPin className="size-4" /> Your device location
            </div>
            <div className="num text-lg">
              {capturedPosition.lat.toFixed(7)}, {capturedPosition.lng.toFixed(7)}
            </div>
            <div className="text-muted-foreground">
              {capturedPosition.source === "device_gps"
                ? `Device GPS, accurate to ±${Math.round(capturedPosition.accuracy)} m`
                : "Adjusted by hand by the operator"}
            </div>
            <div className="grid max-w-md grid-cols-2 gap-2">
              {(["lat", "lng"] as const).map((key) => (
                <label key={key} className="text-xs text-muted-foreground">
                  {key === "lat" ? "Latitude" : "Longitude"}
                  <input
                    type="number"
                    step="0.0000001"
                    value={capturedPosition[key]}
                    onChange={(event) =>
                      setCapturedPosition((current) =>
                        current
                          ? {
                              ...current,
                              [key]: Number(event.target.value),
                              source: "operator_selected",
                              operatorConfirmed: false,
                            }
                          : current,
                      )
                    }
                    className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="sm"
                variant={capturedPosition.operatorConfirmed ? "outline" : "default"}
                disabled={capturedPosition.operatorConfirmed}
                onClick={() => {
                  if (!capturedPosition) return;
                  const confirmed = { ...capturedPosition, operatorConfirmed: true };
                  setCapturedPosition(confirmed);
                  const location: RescueLocation = {
                    lat: confirmed.lat,
                    lng: confirmed.lng,
                    accuracyMeters: confirmed.source === "device_gps" ? confirmed.accuracy : null,
                    timestamp: confirmed.capturedAt,
                    source: confirmed.source,
                    operatorConfirmed: true,
                  };
                  for (const detection of detectionsRef.current) {
                    upsertRescueDetection(detection, location);
                    if (detection.status === "awaiting_verification")
                      void rescueDetectionService
                        .ingest(mission.id, detection, location)
                        .catch((cause) =>
                          setError(
                            cause instanceof Error
                              ? cause.message
                              : "Detection location could not be saved.",
                          ),
                        );
                  }
                }}
              >
                <MapPin />
                {capturedPosition.operatorConfirmed
                  ? "Location confirmed"
                  : "Confirm this location"}
              </Button>
              <a
                className="text-xs font-medium text-primary underline-offset-4 hover:underline"
                href={`https://www.google.com/maps?q=${capturedPosition.lat},${capturedPosition.lng}`}
                target="_blank"
                rel="noreferrer"
              >
                Open in Google Maps
              </a>
            </div>
            <p className="text-xs text-muted-foreground">
              Taken {new Date(capturedPosition.capturedAt).toLocaleString()}. The photo stays in
              this browser.
            </p>
          </div>
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        A person is only sent help after an operator confirms them. The AI does not decide whether
        anyone is alive, and it does no face recognition. A small snapshot of each confirmed person
        is shared with the rescue team so they know who to look for.
      </p>
    </div>
  );
}

/** What the AI thinks this person needs, with its reasons, for the operator to check. */
function NeedsCard({ assessment }: { assessment: NeedsAssessment }) {
  const urgent = assessment.priority === 1;
  return (
    <div
      className={cn(
        "rounded-lg border p-2.5 text-xs",
        urgent ? "border-destructive/40 bg-destructive/5" : "border-border bg-elevated/40",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <strong className={cn("text-sm", urgent ? "text-destructive" : "text-foreground")}>
          {assessment.label}
        </strong>
        <StatusBadge tone={urgent ? "critical" : assessment.priority === 2 ? "warning" : "neutral"}>
          {PRIORITY_LABEL[assessment.priority]}
        </StatusBadge>
      </div>
      <div className="mt-1 text-muted-foreground">
        Suggested: <span className="text-foreground">{PAYLOAD_LABEL[assessment.payloadKind]}</span>
      </div>
      <details className="mt-1">
        <summary className="text-muted-foreground hover:text-foreground">Why?</summary>
        <ul className="mt-1 list-disc pl-4 text-muted-foreground">
          {assessment.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
