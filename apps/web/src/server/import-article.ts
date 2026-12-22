import { join } from "node:path";
import { Worker } from "node:worker_threads";

export interface ExtractedArticle {
  title: string;
  content: string;
  thumbnail: string;
}

const TIMEOUT_MS = 15_000;
const MAX_WORKERS = 2;
const MAX_HEAP_MB = 384;
let running = 0;

/**
 * Reads the article out of a page in a worker thread. Throws BUSY when enough
 * pages are being read already, EXTRACT_FAILED for a page without an
 * article, and RESPONSE_TOO_LARGE for one that needs too much time or memory.
 */
export async function extractArticle(
  html: string,
  url: string,
  timeoutMs = TIMEOUT_MS
): Promise<ExtractedArticle> {
  if (running >= MAX_WORKERS) throw new Error("BUSY");
  running += 1;

  let worker: Worker | undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<ExtractedArticle>((resolve, reject) => {
      const fail = (code: string) => reject(new Error(code));
      worker = new Worker(join(process.cwd(), "import-article-worker.js"), {
        workerData: { html, url },
        // Not the server's own --require preloads, which a worker would inherit.
        execArgv: [],
        resourceLimits: { maxOldGenerationSizeMb: MAX_HEAP_MB }
      });
      worker.once("message", resolve);
      worker.once("error", (error: NodeJS.ErrnoException) => {
        if (error.message !== "EXTRACT_FAILED") {
          console.warn("Import: a page could not be read", { error: error.message });
        }
        fail(error.code === "ERR_WORKER_OUT_OF_MEMORY" ? "RESPONSE_TOO_LARGE" : "EXTRACT_FAILED");
      });
      worker.once("exit", () => fail("EXTRACT_FAILED"));
      timer = setTimeout(() => fail("RESPONSE_TOO_LARGE"), timeoutMs);
    });
  } finally {
    clearTimeout(timer);
    // The place is free only once the thread is really gone.
    await worker?.terminate();
    running -= 1;
  }
}
