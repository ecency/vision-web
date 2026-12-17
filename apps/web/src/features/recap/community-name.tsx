"use client";

import { getCommunityQueryOptions } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import React from "react";

/** A community's title for its hive-NNNNNN id, the id until it loads. */
export function CommunityName({ name }: { name: string }) {
  const { data } = useQuery(getCommunityQueryOptions(name, "", true));
  return <>{data?.title || name}</>;
}
