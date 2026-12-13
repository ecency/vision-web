import { decodeToken } from "@/utils";
import { EcencyConfigManager } from "@/config";

export async function POST(req: Request) {
  const hsSecret = EcencyConfigManager.CONFIG.service.hsClientSecret;
  if (!hsSecret || Boolean(parseInt(EcencyConfigManager.CONFIG.privateMode, 10))) {
    return Response.json(
      { error: "Please, configure hivesigner client secret in configuration file based on template." },
      { status: 503 }
    );
  }

  let body: { code?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body.code !== "string" || !decodeToken(body.code)) {
    return Response.json({ error: "Code missed" }, { status: 400 });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    // In the body, not the query string: URLs are what servers and proxies log.
    // Never follow a redirect: a 307/308 keeps the body, so following one would
    // resend the secret to whatever origin it names. It answers 502 instead.
    const upstream = await fetch("https://hivesigner.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: body.code, client_secret: hsSecret }),
      redirect: "error",
      signal: controller.signal
    });
    const upstreamBody = await upstream.json();

    return Response.json(upstreamBody, { status: upstream.status });
  } catch (error) {
    const timedOut = (error as { name?: string }).name === "AbortError";

    return Response.json(
      {
        error: timedOut
          ? "Hivesigner token refresh timed out"
          : "Unable to refresh Hivesigner token",
      },
      { status: timedOut ? 504 : 502 }
    );
  } finally {
    clearTimeout(timeout);
  }
}
