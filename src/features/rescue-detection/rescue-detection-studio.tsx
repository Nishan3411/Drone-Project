import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Image as ImageIcon,
  Loader2,
  LocateFixed,
  MapPin,
  Play,
  ShieldCheck,
  Square,
  Upload,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel, StatusBadge } from "@/components/aegis/primitives";
import { useMission } from "@/lib/mission-store";
import { useAuth } from "@/lib/auth-context";
import type { RescueLocation } from "@/lib/mission-types";
import { rescueDetectionService } from "@/services/api/rescue-detection-service";
import { acceptedImageTypes, acceptedVideoTypes, rescueDetectionConfig } from "./config";
import { CentroidTracker } from "./tracker";
import type { RawModelDetection, RescueDetection, RescueSource, VerificationStatus } from "./types";
import { detectRelevantObjects, detectorModelInfo } from "./yolo-detector";
import { cameraErrorMessage, validateMediaFile } from "./media-validation";

const activityLabel = {
  movement_detected: "Possible activity - movement detected",
  stationary: "Stationary - verification required",
  no_track_available: "No track available",
};

function simulatedLocation(trackId: string): RescueLocation {
  const n = Number(trackId.replace(/\D/g, "")) || 1;
  return {
    lat: 22.3071 + n * 0.00012,
    lng: 73.1812 + n * 0.00009,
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
  const { mission, demoMode, upsertRescueDetection, recordRescueDecision, confirmRescueTarget } =
    useMission();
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
  const [capturedPosition, setCapturedPosition] = useState<CapturedPosition>();
  const [locating, setLocating] = useState(false);
  const [rawPredictions, setRawPredictions] = useState<RawModelDetection[]>([]);
  const [metrics, setMetrics] = useState({ inferenceMs: 0, fps: 0 });

  const locationFor = useCallback(
    (trackId: string) =>
      capturedPosition
        ? {
            lat: capturedPosition.lat,
            lng: capturedPosition.lng,
            accuracyMeters:
              capturedPosition.source === "device_gps" ? capturedPosition.accuracy : null,
            timestamp: capturedPosition.capturedAt,
            source: capturedPosition.source,
            operatorConfirmed: capturedPosition.operatorConfirmed,
          }
        : demoMode
          ? simulatedLocation(trackId)
          : null,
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

  const drawBoxes = useCallback((ctx: CanvasRenderingContext2D, items: RescueDetection[]) => {
    ctx.lineWidth = 3;
    ctx.font = "600 15px ui-monospace, monospace";
    for (const detection of items) {
      const { x, y, width, height } = detection.bbox;
      const color = detection.objectType === "person" ? "#22d3ee" : "#f59e0b";
      const classLabel = detection.needsReview
        ? `POSSIBLE ${detection.className.toUpperCase()}`
        : detection.className.toUpperCase();
      const label = `${classLabel} ${detection.trackId.toUpperCase()} ${(detection.confidence * 100).toFixed(1)}%`;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.strokeRect(x, y, width, height);
      const labelWidth = ctx.measureText(label).width + 12;
      ctx.fillRect(x, Math.max(0, y - 24), labelWidth, 24);
      ctx.fillStyle = "#07131a";
      ctx.fillText(label, x + 6, Math.max(17, y - 7));
    }
  }, []);

  const analyzeCanvas = useCallback(
    async (activeSource: RescueSource) => {
      const canvas = canvasRef.current;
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
        detectionsRef.current = next;
        setDetections(next);
        setStatus(
          next.length
            ? `${next.length} relevant object(s) detected - awaiting operator verification.`
            : "AI analysis completed: no supported object detected.",
        );
        for (const detection of next) {
          const location = locationFor(detection.trackId);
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
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      drawBoxes(ctx, detectionsRef.current);
    }
    frame.current += 1;
    const sampleInterval =
      1000 /
      (sourceRef.current === "video"
        ? rescueDetectionConfig.videoSampleFps
        : Math.max(1, 30 / rescueDetectionConfig.frameSkip));
    if (window.performance.now() - lastInferenceAt.current >= sampleInterval && sourceRef.current) {
      lastInferenceAt.current = window.performance.now();
      void analyzeCanvas(sourceRef.current);
    }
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

  const loadFile = async (file: File) => {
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
      if (ctx) drawBoxes(ctx, detectionsRef.current);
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
  ) => {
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
    const location = locationFor(detection.trackId);
    if (!location) {
      setError("Live mode requires a confirmed camera-device or drone GNSS location.");
      return;
    }
    try {
      await rescueDetectionService.verify(
        detection.detectionId,
        decision,
        location,
        decision === "confirmed_person"
          ? "Operator confirmed a visible person from the current AI media evidence."
          : decision === "needs_inspection"
            ? "Operator requested additional inspection of the current AI media evidence."
            : "Operator rejected the current AI media evidence as a false detection.",
      );
    } catch {
      setError("Backend unavailable. Decision is shown locally but was not persisted.");
    }
    if (decision === "confirmed_person" && detection.objectType === "person") {
      confirmRescueTarget(detection, location);
    }
  };

  const persons = detections.filter((item) => item.objectType === "person").length;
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
          <div className="relative min-h-[420px] overflow-hidden rounded-sm border border-border bg-black">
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
                <div className="text-xl font-bold">0</div>
                <div className="text-[10px]">UNKNOWN</div>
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
                const location = locationFor(detection.trackId);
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
                    <div className="rounded border border-warning/30 bg-warning/5 p-2 text-xs">
                      <strong>
                        {location
                          ? capturedPosition
                            ? "CAMERA DEVICE LOCATION"
                            : "SIMULATED TARGET LOCATION"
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
