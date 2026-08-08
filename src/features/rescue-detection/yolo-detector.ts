import { rescueDetectionConfig } from "./config";
import { RESCUE_OBJECT_CLASSES, resolveRescueClass } from "@/shared/rescue-classes";
import type { RawModelDetection } from "./types";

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
};

const moduleUrl = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/+esm";
export const detectorModelInfo = {
  architecture: "YOLOv10n",
  modelId: rescueDetectionConfig.modelId,
  format: "ONNX",
  runtime: "Transformers.js 3.8.1 / ONNX Runtime Web",
  dataset: "COCO (80 classes)",
  weightsSource: "Hugging Face onnx-community/yolov10n",
} as const;
let runtime: Promise<{
  model: YoloModel;
  processor: YoloProcessor;
  RawImage: TransformersModule["RawImage"];
}> | null = null;

async function loadRuntime() {
  if (!runtime) {
    runtime = (async () => {
      const transformers = (await import(/* @vite-ignore */ moduleUrl)) as TransformersModule;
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
  const parsed = predictions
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
        needsReview: score < rescueDetectionConfig.confidenceThreshold,
        bbox: {
          x: Math.max(0, xmin * scaleX),
          y: Math.max(0, ymin * scaleY),
          width: Math.max(0, (xmax - xmin) * scaleX),
          height: Math.max(0, (ymax - ymin) * scaleY),
        },
      } satisfies RawModelDetection;
    })
    .filter((item): item is RawModelDetection => item !== null)
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, rescueDetectionConfig.maxDetections);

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

export function resetDetector() {
  runtime = null;
}
