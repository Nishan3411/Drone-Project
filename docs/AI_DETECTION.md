# AI rescue detection

## Audited architecture

Webcam, uploaded images, and uploaded videos all render into the same browser canvas and call the same `detectRelevantObjects` engine. The engine preprocesses through Transformers.js, executes quantized YOLOv10n ONNX weights, verifies model-provided COCO metadata, filters confidence, applies class-aware NMS, and sends results to one IoU-based temporal tracker. Only detection metadata is sent to the backend; images and video remain in the browser.

## Model metadata

- Model: YOLOv10n
- Model identifier/version: `onnx-community/yolov10n@main`, q8
- Format/runtime: ONNX, locally bundled Transformers.js 3.8.1 and ONNX Runtime Web
- Dataset/classes: COCO, 80 classes
- Input resolution: selected by the model processor using aspect-preserving preprocessing
- Weight source: Hugging Face `onnx-community/yolov10n`
- License: verify the upstream model card before redistribution

The runtime library is local, removing the former jsDelivr dependency. Model weights are downloaded from Hugging Face on first load and browser-cached. A fully offline first launch is therefore not yet supported; compatible licensed weights must be bundled and tested before claiming that.

## Horse/dog root cause

COCO metadata correctly maps dog to class 16 and horse to class 17. The observed cross-video error was caused by tracker state leaking between uploaded media: all animal labels could match a nearby animal track, while historical class scores accumulated forever. A dog analyzed first could therefore retain the winning track label during a later horse video. The fix resets tracking/decisions between sources, uses IoU association, and exponentially decays historical class scores. It does not relabel or inflate model output.

## Configuration

```env
VITE_AI_MODEL_ID=onnx-community/yolov10n
VITE_AI_CONFIDENCE_THRESHOLD=0.50
VITE_AI_REVIEW_CONFIDENCE_THRESHOLD=0.25
VITE_AI_NMS_IOU_THRESHOLD=0.50
VITE_AI_TRACKER_IOU_THRESHOLD=0.25
VITE_AI_CLASS_SCORE_DECAY=0.80
VITE_AI_VIDEO_SAMPLE_FPS=3
VITE_AI_STATIONARY_MS=8000
VITE_AI_MOVEMENT_PIXELS=12
```

Predictions below the review threshold are discarded. Predictions between review and normal thresholds are explicitly marked low-confidence/needs-inspection and cannot be confirmed as a person. Confidence is displayed to one decimal place and is never modified.

## Media, tracking, and safety

- Images: JPEG/PNG, maximum 25 megapixels and 100 MB.
- Video: MP4/WebM/OGG/MOV, sampled at 3 FPS by default, maximum five minutes and 100 MB.
- Webcam: browser permission errors distinguish denied, missing, and busy devices.
- NMS: class-aware IoU suppression preserves nearby distinct people.
- Tracking: lightweight IoU association with five-second expiry and track-level decayed classification.
- Activity: movement, stationary, or unavailable. RGB inference never claims alive, dead, identity, or medical condition.
- Location from a laptop is labelled camera-device location, not target geolocation.

Operator confirmation is mandatory before a person detection creates a rescue alert. Stored records include class, raw confidence, model name/version, track/frame metadata, source, activity, bounding box, location, and verification actor/time/reason. The frame identifier is an evidence reference; binary media evidence is not uploaded in this phase.

## Running and regression checks

Run `npm test`, `npm run test:mysql`, and `npm run test:e2e`. The deterministic regression suite verifies COCO person/dog/horse mapping, NMS, stable tracking, temporal horse classification after a weak dog frame, cross-source reset, and stationary terminology. These are pipeline tests using deterministic model outputs; they do not claim measured real-world model accuracy.

To reproduce a real horse-video assessment, enable `VITE_AI_DEBUG=true`, upload a legally usable horse video, and record the raw model class/confidence across sampled frames. If raw YOLO output itself says dog after preprocessing and mapping are verified, treat that as a model-quality limitation and evaluate a stronger compatible model—never hardcode horse.

## Known limitations

- No face recognition or identity processing.
- No alive/dead classification.
- No genuine drone camera source.
- No fully offline first-load model weights.
- No curated redistributable image/video benchmark is committed; current automated tests measure pipeline correctness, not real-world precision/recall.
- Browser GPU/WASM performance varies by device.
- The current Transformers.js dependency brings in `sharp`; `npm audit --omit=dev` reports two high-severity 2026 libvips advisories with no upstream fix available. Browser inference does not call the Node `sharp` path, but deployment must keep tracking the upstream advisory and upgrade as soon as a patched release exists.
