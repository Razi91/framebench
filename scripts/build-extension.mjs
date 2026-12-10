import { copyFile, mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(root, "dist");

async function buildScript(entry, fileName) {
  await build({
    root,
    configFile: false,
    logLevel: "warn",
    build: {
      outDir,
      emptyOutDir: false,
      copyPublicDir: false,
      target: "es2022",
      minify: "esbuild",
      lib: {
        entry: resolve(root, entry),
        formats: ["iife"],
        name: "Framebench",
        fileName: () => fileName,
      },
    },
  });
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

await buildScript("src/background.ts", "background.js");
await buildScript("src/content.ts", "content.js");
await buildScript("src/popup.ts", "popup.js");

await copyFile(resolve(root, "public/manifest.json"), resolve(outDir, "manifest.json"));
await copyFile(resolve(root, "public/popup.html"), resolve(outDir, "popup.html"));
