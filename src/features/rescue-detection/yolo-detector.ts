import { rescueDetectionConfig } from "./config";
import { readOperatorSettings } from "@/lib/operator-settings";
import {
  COCO_RESCUE_CLASS_IDS,
  RESCUE_OBJECT_CLASSES,
  resolveRescueClass,
} from "@/shared/rescue-classes";
import type { RawModelDetection } from "./types";
// Bundled locally so AI detection works with no internet (e.g. venue Wi-Fi outages).
import ortWasmMjsUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";

interface TensorLike {
  tolist(): number[][][];
}

type YoloModel = ((input: { images: unknown }) => Promise<{ output0: TensorLike }>) & {
  config: { id2label: Record<string, string> };
};

type YoloProcessor = ((image: unknown) => Promise<{
  pixel_values: unknown;
  reshaped_input_sizes: Array<[number, number]>;
}>) &
  Record<string, unknown>;

type TransformersModule = {
  AutoModel: { from_pretrained: (id: string, options?: unknown) => Promise<YoloModel> };
  AutoProcessor: { from_pretrained: (id: string) => Promise<YoloProcessor> };
  RawImage: { fromCanvas: (canvas: HTMLCanvasElement) => unknown };
  env: {
    allowLocalModels: boolean;
    localModelPath: string;
    backends: { onnx: { wasm?: { wasmPaths?: unknown } } };
  };
};

export const detectorModelInfo = {
  architecture: "YOLOv10n",
  modelId: rescueDetectionConfig.modelId,
  format: "ONNX",
  runtime: "Locally bundled Transformers.js 4 / ONNX Runtime Web",
  dataset: "COCO (80 classes)",
  weightsSource: "Hugging Face onnx-community/yolov10n",
  version: "onnx-community/yolov10n@main (q8)",
  classCount: 80,
  inputResolution: "processor-defined dynamic resize",
  offline: true,
} as const;
let runtime: Promise<{
  model: YoloModel;
  processor: YoloProcessor;
  RawImage: TransformersModule["RawImage"];
}> | null = null;

async function loadRuntime() {
  if (!runtime) {
    runtime = (async () => {
      const transformers =
        (await import("@huggingface/transformers")) as unknown as TransformersModule;
      // Serve model weights from /public/models and the ONNX runtime from our own bundle,
      // falling back to the Hugging Face hub only if a local file is missing.
      transformers.env.allowLocalModels = true;
      transformers.env.localModelPath = `${import.meta.env.BASE_URL}models/`;
      const wasm = transformers.env.backends.onnx.wasm;
      if (wasm) wasm.wasmPaths = { mjs: ortWasmMjsUrl, wasm: ortWasmUrl };
      const [model, processor] = await Promise.all([
        transformers.AutoModel.from_pretrained(rescueDetectionConfig.modelId, { dtype: "q8" }),
        transformers.AutoProcessor.from_pretrained(rescueDetectionConfig.modelId),
      ]);
      validateModelClassTable(model.config.id2label);
      return { model, processor, RawImage: transformers.RawImage };
    })();
  }
  return runtime;
}

export function validateModelClassTable(labels: Record<string, string>) {
  for (const [name, id] of Object.entries(COCO_RESCUE_CLASS_IDS)) {
    if (labels[String(id)]?.trim().toLowerCase() !== name)
      throw new Error(
        `Configured model does not support required classes or has a model metadata mismatch: class ${id} must be ${name}, received ${labels[String(id)] ?? "missing"}`,
      );
  }
  const supported = new Set(Object.values(labels).map((label) => label.trim().toLowerCase()));
  const missing = RESCUE_OBJECT_CLASSES.filter((name) => !supported.has(name));
  if (missing.length) {
    throw new Error(
      `Configured model ${rescueDetectionConfig.modelId} does not support required classes: ${missing.join(", ")}`,
    );
  }
  return { classCount: Object.keys(labels).length };
}

export async function detectRelevantObjects(canvas: HTMLCanvasElement) {
  const { model, processor, RawImage } = await loadRuntime();
  const image = RawImage.fromCanvas(canvas);
  const processed = await processor(image);
  const output = await model({ images: processed.pixel_values });
  const predictions = output.output0.tolist()[0] as number[][];
  const [newHeight, newWidth] = processed.reshaped_input_sizes[0] as [number, number];
  const scaleX = canvas.width / newWidth;
  const scaleY = canvas.height / newHeight;
  return parseYoloPredictions(predictions, model.config.id2label, scaleX, scaleY);
}

export function parseYoloPredictions(
  predictions: number[][],
  labels: Record<string, string>,
  scaleX = 1,
  scaleY = 1,
): RawModelDetection[] {
  // Operator-tunable in Settings; falls back to the configured default.
  const confirmThreshold = readOperatorSettings().confidenceThreshold / 100;
  const candidates = predictions
    .map((prediction) => {
      const [xmin = 0, ymin = 0, xmax = 0, ymax = 0, score = 0, rawClassId = -1] = prediction;
      const classId = Math.trunc(rawClassId);
      const className = resolveRescueClass(labels[String(classId)] ?? "");
      if (!className || score < rescueDetectionConfig.reviewConfidenceThreshold) return null;
      return {
        objectType: className,
        classId,
        className,
        confidence: score,
        needsReview: score < confirmThreshold,
        bbox: {
          x: Math.max(0, xmin * scaleX),
          y: Math.max(0, ymin * scaleY),
          width: Math.max(0, (xmax - xmin) * scaleX),
          height: Math.max(0, (ymax - ymin) * scaleY),
        },
      } satisfies RawModelDetection;
    })
    .filter((item): item is RawModelDetection => item !== null)
    .sort((a, b) => b.confidence - a.confidence);
  const parsed = nonMaximumSuppression(candidates, rescueDetectionConfig.nmsIouThreshold).slice(
    0,
    rescueDetectionConfig.maxDetections,
  );

  if (rescueDetectionConfig.debug) {
    console.debug(
      "[Aegis detector] raw supported-class predictions",
      parsed.map(({ classId, className, confidence, bbox }) => ({
        classId,
        className,
        confidence,
        bbox,
      })),
    );
  }
  return parsed;
}

export function boxIou(a: RawModelDetection["bbox"], b: RawModelDetection["bbox"]) {
  const left = Math.max(a.x, b.x),
    top = Math.max(a.y, b.y),
    right = Math.min(a.x + a.width, b.x + b.width),
    bottom = Math.min(a.y + a.height, b.y + b.height);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union = a.width * a.height + b.width * b.height - intersection;
  return union > 0 ? intersection / union : 0;
}
export function nonMaximumSuppression(items: RawModelDetection[], threshold: number) {
  const kept: RawModelDetection[] = [];
  for (const item of [...items].sort((a, b) => b.confidence - a.confidence)) {
    if (
      kept.some(
        (other) =>
          other.objectType === item.objectType && boxIou(other.bbox, item.bbox) >= threshold,
      )
    )
      continue;
    kept.push(item);
  }
  return kept;
}

export function resetDetector() {
  runtime = null;
}
