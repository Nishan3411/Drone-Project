import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Image as ImageIcon,
  Loader2,
  LocateFixed,
  MapPin,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "@tanstack/react-router";
import { Panel, StatusBadge } from "@/components/aegis/primitives";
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
  type NeedsAssessment,
} from "./needs-assessment";
import { estimateGroundPosition } from "./georeference";
import { acceptedImageTypes, acceptedVideoTypes, rescueDetectionConfig } from "./config";
import { CentroidTracker } from "./tracker";
import type { RawModelDetection, RescueDetection, RescueSource, VerificationStatus } from "./types";
import { detectRelevantObjects, detectorModelInfo } from "./yolo-detector";
import { cameraErrorMessage, validateMediaFile } from "./media-validation";

/** Bundled flood clip (Indian Air Force, GODL-India) and the part of it that shows the rescue. */
const FLOOD_SAMPLE = {
  url: "/samples/flood-rescue.webm",
  start: 12,
  end: 43,
  credit: "Video: Indian Air Force / Government of India, Chitravati river floods (GODL-India)",
};
const MIN_REASON_LENGTH = 15;

const activityLabel = {
  movement_detected: "Possible activity - movement detected",
  stationary: "Stationary - verification required",
  no_track_available: "No track available",
};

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
  const [status, setStatus] = useState("Select a camera, image, or video source.");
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
        const className = detection.className.toUpperCase();
        const track = detection.trackId.toUpperCase();
        // Track ids already start with the class name ("person #01"); don't print it twice.
        const subject = track.startsWith(className) ? track : `${className} ${track}`;
        const label = `${detection.needsReview ? "POSSIBLE " : ""}${subject} · ${(detection.confidence * 100).toFixed(1)}%`;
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
        current.startsWith("Loading") ? current : "Loading YOLOv10n / analyzing frame...",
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
        setStatus(
          next.length
            ? `${next.length} relevant object(s) detected - awaiting operator verification.`
            : "AI analysis completed: no supported object detected.",
        );
        for (const detection of next) {
          const location = locationFor(detection);
          if (!location) {
            setStatus(
              "LIVE MODE: capture a camera-device or drone GNSS location before submitting detections.",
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
        setStatus("AI MODEL UNAVAILABLE — no detection conclusion was produced.");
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
    setStatus("Detection stopped. Select a source to continue.");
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
      setStatus("Camera active. Loading YOLO model on first detection...");
      animationRef.current = requestAnimationFrame(renderLoop);
    } catch (cause) {
      setError(cameraErrorMessage(cause));
    }
  };

  // One-click demo: real AI analysis of a real flood rescue clip, no camera or upload needed.
  const loadSample = async () => {
    setError(undefined);
    try {
      const response = await fetch(FLOOD_SAMPLE.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      await loadFile(new File([blob], "flood-rescue.webm", { type: "video/webm" }), {
        start: FLOOD_SAMPLE.start,
        end: FLOOD_SAMPLE.end,
        credit: FLOOD_SAMPLE.credit,
      });
    } catch {
      setError("The flood video could not be loaded. Upload an image or video instead.");
    }
  };

  /** Freeze the video on the current frame so the operator can review each person calmly. */
  const toggleFreeze = async () => {
    const video = videoRef.current;
    if (!video || sourceRef.current !== "video") return;
    if (!video.paused) {
      video.pause();
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      setFrozen(true);
      setStatus("Frame frozen for review. Resume to keep scanning.");
      return;
    }
    await video.play();
    setFrozen(false);
    animationRef.current = requestAnimationFrame(renderLoop);
  };

  const loadFile = async (file: File, clip?: { start: number; end: number; credit: string }) => {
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
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = URL.createObjectURL(file);
    if (image) {
      const element = imageRef.current!;
      element.src = objectUrlRef.current;
      await element.decode();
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
        element.onloadedmetadata = () => resolve();
        element.onerror = () => reject(new Error("VIDEO_PROCESSING_FAILED"));
      });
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
      if (clip) element.currentTime = clip.start;
      await element.play();
      setSource("video");
      sourceRef.current = "video";
      setStatus("Video active. Sampling frames for detection.");
      animationRef.current = requestAnimationFrame(renderLoop);
    }
  };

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
    try {
      await rescueDetectionService.verify(detection.detectionId, decision, location, reason);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        // The server refused (e.g. missing justification): do not pretend it was confirmed.
        setError(cause.message);
        return undefined;
      }
      setError("Backend unavailable. Decision is shown locally but was not persisted.");
    }
    if (decision === "confirmed_person" && detection.objectType === "person") {
      const targetId = confirmRescueTarget(detection, location, assessment);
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
    await loadSample();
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
  const highestPerson = Math.max(
    0,
    ...detections.filter((item) => item.objectType === "person").map((item) => item.confidence),
  );

  return (
    <div className="space-y-3">
      <Panel
        title="RESCUE DETECTION"
        eyebrow={`Local ${detectorModelInfo.architecture} inference`}
        bodyClassName="p-3 space-y-3"
      >
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={startCamera}>
            <Camera className="size-4" /> Start Camera
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void captureLocationAndPhoto()}
            disabled={locating}
          >
            {locating ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <LocateFixed className="size-4" />
            )}
            {locating
              ? "Getting accurate location..."
              : capturedPosition
                ? "Refresh Location + Photo"
                : "Capture My Location + Photo"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void loadSample()}
            className="border-primary/50 text-primary hover:bg-primary/10"
          >
            <Sparkles className="size-4" /> Try flood video
          </Button>
          {source === "video" && (
            <Button size="sm" variant="outline" onClick={() => void toggleFreeze()}>
              {frozen ? <Play className="size-4" /> : <Pause className="size-4" />}
              {frozen ? "Resume video" : "Freeze frame"}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={stop}>
            <Square className="size-4" /> Stop
          </Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-elevated">
            <Upload className="size-4" /> Upload image/video
            <input
              type="file"
              className="sr-only"
              accept="image/jpeg,image/png,video/mp4,video/webm,video/ogg,video/quicktime"
              onChange={(event) => event.target.files?.[0] && void loadFile(event.target.files[0])}
            />
          </label>
          <StatusBadge
            tone={
              modelState === "ready" ? "success" : modelState === "error" ? "warning" : "primary"
            }
          >
            {modelState === "loading" && <Loader2 className="mr-1 inline size-3 animate-spin" />}
            {modelState === "idle" ? "MODEL NOT LOADED" : `MODEL ${modelState.toUpperCase()}`}
          </StatusBadge>
          {modelState === "ready" && (
            <span className="rounded border border-border px-2 py-1 text-xs">
              AI FPS: {metrics.fps.toFixed(1)} · Inference: {metrics.inferenceMs.toFixed(0)} ms
            </span>
          )}
        </div>
        {confirmedTargetIds.length > 0 && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-success/40 bg-success/10 p-3 text-sm"
          >
            <span className="text-success">
              <strong>{confirmedTargetIds.join(", ")}</strong> confirmed.{" "}
              {confirmedTargetIds.length > 1
                ? `${confirmedTargetIds.length} rescue alerts were raised, most urgent first.`
                : "A rescue alert was raised for the response team."}
            </span>
            <Link
              to="/alerts"
              search={{ target: confirmedTargetIds[0] }}
              className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-1.5 text-[12px] font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Open rescue alert →
            </Link>
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-sm border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            {error}
          </div>
        )}
        {rescueDetectionConfig.debug && (
          <details className="rounded-sm border border-border bg-elevated/30 p-3 text-xs">
            <summary className="cursor-pointer font-semibold text-primary">
              Developer model output ({rawPredictions.length})
            </summary>
            <div className="mt-2 grid gap-1 text-muted-foreground">
              <div>
                {detectorModelInfo.modelId} · {detectorModelInfo.format} ·{" "}
                {detectorModelInfo.dataset}
              </div>
              {rawPredictions.map((prediction, index) => (
                <code key={`${prediction.classId}-${index}`} className="block whitespace-pre-wrap">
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
        {capturedPosition && (
          <div className="grid gap-3 rounded-sm border border-primary/40 bg-primary/5 p-3 md:grid-cols-[160px_1fr]">
            <img
              src={capturedPosition.photo}
              alt="Location capture"
              className="h-28 w-40 rounded-sm border border-border object-cover"
            />
            <div className="space-y-1 text-sm">
              <div className="flex items-center gap-2 font-semibold text-primary">
                <MapPin className="size-4" /> DEVICE LOCATION CAPTURED
              </div>
              <div className="num text-lg">
                {capturedPosition.lat.toFixed(7)}, {capturedPosition.lng.toFixed(7)}
              </div>
              <div>
                {capturedPosition.source === "device_gps"
                  ? `Device GPS accuracy radius: ±${Math.round(capturedPosition.accuracy)} metres`
                  : "Location adjusted manually by the operator"}
              </div>
              <div className="grid grid-cols-2 gap-2 py-1">
                <label className="text-xs">
                  Latitude
                  <input
                    type="number"
                    step="0.0000001"
                    value={capturedPosition.lat}
                    onChange={(event) =>
                      setCapturedPosition((current) =>
                        current
                          ? {
                              ...current,
                              lat: Number(event.target.value),
                              source: "operator_selected",
                              operatorConfirmed: false,
                            }
                          : current,
                      )
                    }
                    className="mt-1 w-full rounded border border-border bg-background px-2 py-1"
                  />
                </label>
                <label className="text-xs">
                  Longitude
                  <input
                    type="number"
                    step="0.0000001"
                    value={capturedPosition.lng}
                    onChange={(event) =>
                      setCapturedPosition((current) =>
                        current
                          ? {
                              ...current,
                              lng: Number(event.target.value),
                              source: "operator_selected",
                              operatorConfirmed: false,
                            }
                          : current,
                      )
                    }
                    className="mt-1 w-full rounded border border-border bg-background px-2 py-1"
                  />
                </label>
              </div>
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
                              : "Detection location could not be persisted.",
                          ),
                        );
                  }
                }}
              >
                <MapPin className="size-3" />
                {capturedPosition.operatorConfirmed
                  ? "Location Marker Confirmed"
                  : "Confirm Location Marker"}
              </Button>
              <div className="text-xs text-muted-foreground">
                Captured {new Date(capturedPosition.capturedAt).toLocaleString()}. Photo remains in
                this browser.
              </div>
              <a
                className="inline-block text-xs font-semibold text-primary underline"
                href={`https://www.google.com/maps?q=${capturedPosition.lat},${capturedPosition.lng}`}
                target="_blank"
                rel="noreferrer"
              >
                Open coordinates in Google Maps
              </a>
            </div>
          </div>
        )}
        <div className="grid gap-3 xl:grid-cols-[2fr_1fr]">
          <div className="relative aspect-video max-h-[70vh] self-start overflow-hidden rounded-sm border border-border bg-black">
            <video ref={videoRef} className="hidden" muted playsInline onEnded={stop} />
            <img ref={imageRef} className="hidden" alt="Uploaded detection source" />
            <canvas ref={canvasRef} className="absolute inset-0 size-full object-contain" />
            {!source && (
              <div className="absolute inset-0 grid place-items-center text-center text-sm text-muted-foreground">
                <div>
                  <Camera className="mx-auto mb-2 size-10" />
                  Camera and uploads stay in this browser.
                  <br />
                  No face recognition or identity processing.
                </div>
              </div>
            )}
            <div className="absolute bottom-2 left-2 rounded bg-background/85 px-2 py-1 text-xs">
              {status}
            </div>
            {videoCredit && (
              <div className="absolute right-2 top-2 max-w-[60%] rounded bg-background/80 px-2 py-1 text-[10px] text-muted-foreground">
                {videoCredit}
              </div>
            )}
            {frozen && (
              <div className="absolute left-2 top-2 rounded bg-warning/90 px-2 py-1 text-[11px] font-bold text-background">
                FRAME FROZEN FOR REVIEW
              </div>
            )}
          </div>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-center xl:grid-cols-4">
              <div className="rounded border border-border p-2">
                <div className="text-xl font-bold text-primary">{persons}</div>
                <div className="text-[10px]">DETECTED PERSONS</div>
              </div>
              <div className="rounded border border-border p-2">
                <div className="text-xl font-bold text-warning">{animals}</div>
                <div className="text-[10px]">DETECTED ANIMALS</div>
              </div>
              <div className="rounded border border-border p-2">
                <div className="text-xl font-bold text-destructive">{inDanger}</div>
                <div className="text-[10px]">IN DANGER</div>
              </div>
              <div className="rounded border border-border p-2">
                <div className="text-xl font-bold">{(highestPerson * 100).toFixed(1)}%</div>
                <div className="text-[10px]">TOP PERSON</div>
              </div>
            </div>
            {detections.length === 0 ? (
              <div className="rounded border border-border p-6 text-center text-sm text-muted-foreground">
                No relevant object detected.
              </div>
            ) : (
              detections.map((detection) => {
                const location = locationFor(detection);
                return (
                  <div
                    key={detection.detectionId}
                    className="space-y-2 rounded border border-border bg-elevated/40 p-3"
                  >
                    <div className="flex justify-between">
                      <strong>{detection.trackId}</strong>
                      <StatusBadge
                        tone={detection.status === "confirmed_person" ? "success" : "warning"}
                      >
                        {detection.needsReview
                          ? "low confidence"
                          : detection.status.replaceAll("_", " ")}
                      </StatusBadge>
                    </div>
                    <div className="text-sm">
                      {detection.needsReview
                        ? `UNKNOWN / POSSIBLE ${detection.className.toUpperCase()}`
                        : detection.className.toUpperCase()}{" "}
                      - {(detection.confidence * 100).toFixed(1)}%
                    </div>
                    {rescueDetectionConfig.debug && (
                      <div className="font-mono text-[10px] text-muted-foreground">
                        MODEL CLASS #{detection.classId} → {detection.className.toUpperCase()} → UI
                      </div>
                    )}
                    <div className="text-xs text-muted-foreground">
                      {activityLabel[detection.activity]}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {detection.modelName} · {detection.modelVersion} · {detection.frameCount}{" "}
                      sampled frame{detection.frameCount === 1 ? "" : "s"}
                    </div>
                    {assessments.get(detection.detectionId) && (
                      <NeedsCard assessment={assessments.get(detection.detectionId)!} />
                    )}
                    <div className="rounded border border-warning/30 bg-warning/5 p-2 text-xs">
                      <strong>
                        {location
                          ? capturedPosition
                            ? "CAMERA DEVICE LOCATION"
                            : "ESTIMATED FROM DRONE CAMERA (SIMULATED DRONE)"
                          : "LIVE LOCATION UNAVAILABLE"}
                      </strong>
                      <br />
                      {location
                        ? `${location.lat.toFixed(7)}, ${location.lng.toFixed(7)}`
                        : "Capture a confirmed location before rescue verification."}
                      {location?.accuracyMeters !== null &&
                        location?.accuracyMeters !== undefined && (
                          <>
                            <br />
                            Accuracy radius: ±{Math.round(location.accuracyMeters)} metres
                          </>
                        )}
                      <br />
                      {location?.operatorConfirmed ? "MARKER CONFIRMED" : "MARKER NOT CONFIRMED"}
                    </div>
                    {detection.status === "awaiting_verification" && user?.role !== "observer" && (
                      <div className="grid gap-1">
                        {detection.objectType === "person" && !detection.needsReview && (
                          <Button
                            size="sm"
                            disabled={!location}
                            onClick={() => void verify(detection, "confirmed_person")}
                          >
                            <ShieldCheck className="size-3" /> Confirmed Person
                          </Button>
                        )}
                        {detection.objectType === "person" &&
                          detection.needsReview &&
                          (justifying === detection.detectionId ? (
                            <div className="space-y-1 rounded border border-warning/40 p-2">
                              <label className="block text-[11px] font-semibold text-warning">
                                Low AI confidence: what do you see?
                                <textarea
                                  value={justification}
                                  onChange={(event) => setJustification(event.target.value)}
                                  placeholder="e.g. Person clearly visible on the roof of a submerged vehicle"
                                  className="mt-1 min-h-16 w-full rounded border border-border bg-background p-2 text-xs font-normal text-foreground"
                                />
                              </label>
                              <Button
                                size="sm"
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
                                <ShieldCheck className="size-3" /> Confirm with this reason
                              </Button>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setJustifying(detection.detectionId);
                                setJustification("");
                              }}
                            >
                              <ShieldCheck className="size-3" /> Confirm person (reason required)
                            </Button>
                          ))}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void verify(detection, "needs_inspection")}
                        >
                          <Play className="size-3" /> Needs Inspection
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void verify(detection, "false_detection")}
                        >
                          False Detection
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
        <div className="flex gap-4 text-xs text-muted-foreground">
          <span>
            <ImageIcon className="mr-1 inline size-3" />
            JPG/PNG
          </span>
          <span>
            <Video className="mr-1 inline size-3" />
            MP4/WebM/OGG/MOV
          </span>
          <span>
            Operator verification is mandatory. AI does not determine whether anyone is alive or
            dead.
          </span>
        </div>
      </Panel>
    </div>
  );
}

/** What the AI thinks this person needs, with its reasons, for the operator to check. */
function NeedsCard({ assessment }: { assessment: NeedsAssessment }) {
  const tone =
    assessment.priority === 1
      ? "border-destructive/50 bg-destructive/10"
      : assessment.priority === 2
        ? "border-warning/50 bg-warning/10"
        : "border-border bg-elevated/40";
  return (
    <div className={cn("space-y-1 rounded border p-2 text-xs", tone)}>
      <div className="flex items-center justify-between gap-2">
        <strong className="text-[12px]">{assessment.label}</strong>
        <StatusBadge
          tone={
            assessment.priority === 1
              ? "critical"
              : assessment.priority === 2
                ? "warning"
                : "neutral"
          }
        >
          {PRIORITY_LABEL[assessment.priority]}
        </StatusBadge>
      </div>
      <div>
        Suggested help: <strong>{PAYLOAD_LABEL[assessment.payloadKind]}</strong>
      </div>
      <ul className="list-disc pl-4 text-muted-foreground">
        {assessment.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </div>
  );
}
