import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import compression from "compression";
import express, { Router, type RequestHandler } from "express";

const OUTPUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.output");

/** The built website (`npm run build`), or undefined when it has not been built. */
export async function loadSite(): Promise<RequestHandler | undefined> {
  const entry = path.join(OUTPUT, "server/index.mjs");
  if (!existsSync(entry)) return undefined;
  const built = (await import(pathToFileURL(entry).href)) as { middleware?: RequestHandler };
  if (!built.middleware) return undefined;

  const site = Router();
  site.use(compression());
  site.use(
    // File names in /assets contain a hash of their content, so they never change.
    "/assets",
    express.static(path.join(OUTPUT, "public/assets"), { immutable: true, maxAge: "1y" }),
  );
  site.use(express.static(path.join(OUTPUT, "public"), { index: false, maxAge: "1h" }));
  site.use(built.middleware);
  return site;
}
