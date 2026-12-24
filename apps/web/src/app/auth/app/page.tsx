import { AuthEmailLoginPage } from "@/app/auth/_page";

export const dynamic = "force-dynamic";

// The login link of the "account created" e-mail under a path of its own, so the app can claim it
// and leave /auth, HiveSigner's callback, to the browser (ecency/vision-mobile#3819). A phone
// without the app gets this page.
export default function AuthApp() {
  return <AuthEmailLoginPage />;
}
