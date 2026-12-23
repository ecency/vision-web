"use client";

import { PropsWithChildren, ReactNode } from "react";
import { useHydrated } from "@/api/queries/useHydrated";

/** Shows the fallback on the server and in the first pass in the browser, which have to be the same. */
export function SSRSafe(props: PropsWithChildren<{ fallback?: ReactNode }>) {
  return useHydrated() ? props.children : (props.fallback ?? null);
}
