import { fork } from "node:child_process";
import { join } from "node:path";

export interface ExtractedArticle {
  title: string;
  content: string;
  thumbnail: string;
}

const TIMEOUT_MS = 15_000;
const MAX_PROCESSES = 2;
const MAX_HEAP_MB = 384;
let running = 0;

/**
 * Reads the article out of a page in a process of its own: a thread would take
 * the server's heap limit from NODE_OPTIONS over its own. Throws BUSY when
 * enough pages are being read already, EXTRACT_FAILED for a page without an
 * article, and RESPONSE_TOO_LARGE for one that needs too much time or memory.
 */
export async function extractArticle(
  html: string,
  url: string,
  { timeoutMs = TIMEOUT_MS, heapMb = MAX_HEAP_MB } = {}
): Promise<ExtractedArticle> {
  if (running >= MAX_PROCESSES) throw new Error("BUSY");
  running += 1;

  let timer: NodeJS.Timeout | undefined;
  try {
    const child = fork(join(process.cwd(), "import-article-worker.js"), [], {
      // Neither the server's flags and preloads nor its environment.
      execArgv: [`--max-old-space-size=${heapMb}`],
      env: { NODE_ENV: process.env.NODE_ENV, TZ: process.env.TZ },
      stdio: ["ignore", "ignore", "ignore", "ipc"]
    });
    const gone = new Promise<NodeJS.Signals | null>((resolve) => {
      child.once("exit", (_code, signal) => resolve(signal));
      child.once("error", (error) => {
        console.warn("Import: the reader did not start", { error: error.message });
        resolve(null);
      });
    });
    try {
      return await new Promise<ExtractedArticle>((resolve, reject) => {
        const fail = (code: string) => reject(new Error(code));
        child.once("message", ({ article, error }: { article?: ExtractedArticle; error?: string }) => {
          if (article) return resolve(article);
          if (error !== "EXTRACT_FAILED") console.warn("Import: a page could not be read", { error });
          fail("EXTRACT_FAILED");
        });
        // Node aborts when it runs out of memory.
        void gone.then((signal) => fail(signal ? "RESPONSE_TOO_LARGE" : "EXTRACT_FAILED"));
        timer = setTimeout(() => fail("RESPONSE_TOO_LARGE"), timeoutMs);
        child.send({ html, url }, (error) => error && fail("EXTRACT_FAILED"));
      });
    } finally {
      // The place is free only once the process is really gone.
      child.kill("SIGKILL");
      await gone;
    }
  } finally {
    clearTimeout(timer);
    running -= 1;
  }
}
