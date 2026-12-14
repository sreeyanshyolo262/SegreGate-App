// The on-device waste classifier.
//
// A MobileNetV3 fine-tuned on eight waste categories (see ml/ in this repo)
// runs in the browser through ONNX Runtime's WebAssembly backend. Nothing
// leaves the phone unless the model is unsure, in which case Scan.tsx sends the
// photo to the vision model on the server instead.
//
// The runtime and the weights are about 9 MB together, so they are fetched the
// first time a resident opens Scan, never on app start.
import * as ort from "onnxruntime-web/wasm";
import type { BinId } from "./api";

export interface ClassInfo {
  id: string;
  label: string;
  bin: BinId;
  note: string;
}

interface Labels {
  input: { name: string; size: number; mean: number[]; std: number[] };
  output: { name: string };
  classes: ClassInfo[];
}

export interface Prediction {
  info: ClassInfo;
  confidence: number;
}

// Below this the model's guess isn't trustworthy enough to show on its own, so
// the photo goes to the vision model instead.
//
// On the held-out test set this keeps 87% of photos on the phone at 98.7%
// category accuracy (99.7% by bin). The sweep in ml/eval.py says 0.65 would do,
// but those test images come from the same public datasets as training; a photo
// taken in a resident's kitchen is harder, so the shipped value is deliberately
// stricter. Being unsure costs one API call. Being confidently wrong costs a
// resident's trust in the whole app.
export const CONFIDENCE_FLOOR = 0.72;

const MODEL_URL = "/model/waste-classifier.onnx";
const LABELS_URL = "/model/labels.json";

// One thread: cross-origin isolation isn't set on the deploy, so SharedArrayBuffer
// is unavailable. A single 224px inference is a few tens of milliseconds anyway.
ort.env.wasm.numThreads = 1;
// In a build, Vite emits the runtime's WebAssembly files as hashed assets and
// the default resolution finds them. The dev server doesn't, so there they are
// served from /ort/ by the ortWasmDev plugin in vite.config.ts.
if (import.meta.env.DEV) ort.env.wasm.wasmPaths = "/ort/";

let loading: Promise<{ session: ort.InferenceSession; labels: Labels }> | null = null;

/** Fetch the weights and start the runtime. Safe to call repeatedly. */
export function load() {
  if (!loading) {
    loading = (async () => {
      const [session, res] = await Promise.all([
        ort.InferenceSession.create(MODEL_URL, { executionProviders: ["wasm"], graphOptimizationLevel: "all" }),
        fetch(LABELS_URL),
      ]);
      if (!res.ok) throw new Error("Could not load the model labels");
      const labels = (await res.json()) as Labels;
      return { session, labels };
    })().catch((e) => {
      loading = null; // let the next attempt retry rather than cache the failure
      throw e;
    });
  }
  return loading;
}

export const isLoaded = () => loading !== null;

/**
 * Centre-crop to a square, resize to the model's input, and normalise exactly
 * the way ml/train.py did. Any drift here quietly costs accuracy, so the mean
 * and std come from labels.json rather than being written out again.
 */
function toTensor(source: CanvasImageSource, w: number, h: number, labels: Labels) {
  const size = labels.input.size;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is unavailable");

  const side = Math.min(w, h);
  ctx.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  const [mr, mg, mb] = labels.input.mean;
  const [sr, sg, sb] = labels.input.std;
  const out = new Float32Array(3 * size * size);
  const plane = size * size;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    out[p] = (data[i] / 255 - mr) / sr;
    out[plane + p] = (data[i + 1] / 255 - mg) / sg;
    out[2 * plane + p] = (data[i + 2] / 255 - mb) / sb;
  }
  return new ort.Tensor("float32", out, [1, 3, size, size]);
}

/** Run the model and return every class, most likely first. */
export async function classify(source: CanvasImageSource, w: number, h: number): Promise<Prediction[]> {
  const { session, labels } = await load();
  const tensor = toTensor(source, w, h, labels);
  const result = await session.run({ [labels.input.name]: tensor });
  const probs = result[labels.output.name].data as Float32Array;

  return labels.classes
    .map((info, i) => ({ info, confidence: probs[i] ?? 0 }))
    .sort((a, b) => b.confidence - a.confidence);
}
