"use client";

import { Feedback } from "@/features/shared/feedback";
import { Navbar } from "@/features/shared/navbar";
import { Theme } from "@/features/shared/theme";
import { PropsWithChildren } from "react";
import { PublishOnboarding } from "./_components";
import "./page.scss";
import { PublishStateProvider, UploadTrackerProvider } from "./_hooks";
import { usePathname } from "next/navigation";

// A stored draft and a published post are edited on pages of their own. What was loaded there
// must not become the start of the next post, so it is kept for that page only.
const OWN_POST = /^\/publish\/(?:drafts|entry)\//;

export default function Layout({ children }: PropsWithChildren) {
  const pathname = usePathname() ?? "";

  return (
    <>
      <Theme />
      <Feedback />
      <Navbar />
      <div className="bg-blue-duck-egg dark:bg-dark-700 pb-4 md:pb-8 xl:pb-12">
        <div className="pt-16 md:pt-24 min-h-[100vh] mb-24 md:mb-0">
          <PublishStateProvider key={OWN_POST.test(pathname) ? pathname : "new"}>
            <UploadTrackerProvider>{children}</UploadTrackerProvider>
          </PublishStateProvider>
        </div>
      </div>
      <PublishOnboarding />
    </>
  );
}
