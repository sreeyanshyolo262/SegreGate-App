import { createReadStream } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// In a production build Vite resolves the ONNX runtime's own reference to its
// WebAssembly files and emits them as hashed assets. The dev server does not,
// because the runtime is a pre-bundled dependency, so serve them here instead.
// classifier.ts points wasmPaths at /ort/ only when import.meta.env.DEV is set.
function ortWasmDev(): Plugin {
  const files = ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"];
  const types: Record<string, string> = { ".wasm": "application/wasm", ".mjs": "text/javascript" };
  // resolve() honours the package's exports map, which doesn't list dist/*, so
  // resolve the entry point and walk to the dist folder beside it.
  const dist = path.dirname(createRequire(import.meta.url).resolve("onnxruntime-web"));
  return {
    name: "ort-wasm-dev",
    apply: "serve",
    configureServer(server) {
      for (const file of files) {
        server.middlewares.use(`/ort/${file}`, (_req, res) => {
          res.setHeader("Content-Type", types[path.extname(file)]);
          res.setHeader("Cache-Control", "no-cache");
          createReadStream(path.join(dist, file)).pipe(res);
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), ortWasmDev()],
  server: { port: 1421, strictPort: true },
});
