import { NextResponse } from "next/server";

// Apple reads this from /.well-known/apple-app-site-association first and the
// site root second (next.config.js rewrites the former here). Its CDN keeps a
// copy and re-fetches on its own schedule, so a path added here reaches
// devices some time later.
export function GET() {
  return NextResponse.json({
    applinks: {
      apps: [],
      details: [
        {
          // Waves gets its sign-in answer from the Ecency app here
          // (ecency/vision-mobile#3791). Apple gives a URL to the first entry
          // that matches it, so Waves comes first: no path added to the Ecency
          // app below can take the sign-in code.
          appID: "75B6RXTKGT.com.ecency.waves",
          paths: ["/waves-signin"]
        },
        {
          appID: "75B6RXTKGT.app.esteem.mobile.ios",
          paths: [
            "/@*",
            "/*/@*/*",
            "/hot/*",
            "/trending/*",
            "/created/*",
            "/hot",
            "/trending",
            "/created",
            // The waves feed, a wave, and the composer link the Honeyback game
            // and the web share cards open (/waves?text=...): without these the
            // app is never offered and the link lands in the browser.
            "/waves",
            "/waves/*",
            // Signup and purchase links the native app routes. /auth and the paths
            // under it stay out: they are the website's login callbacks, and listing
            // one would hand a website login to the app. /auth/app alone is the
            // app's: the login link of the account e-mail (ecency/vision-mobile#3819).
            "/signup",
            "/signup/*",
            "/purchase",
            "/purchase/*",
            "/auth/app",
            // The chats page and a chat channel (/chats/<channel id>), for the app
            // version that opens them (ecency/vision-mobile#3753). A community's
            // chat (/chats/<community>/channel) stays on the web: "*" matches
            // across "/", and Apple takes the first matching entry, so the NOT
            // entry has to come before "/chats/*".
            "/chats",
            "NOT /chats/*/channel",
            "/chats/*"
          ]
        }
      ]
    }
  });
}
