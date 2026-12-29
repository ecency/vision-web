import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { CONFIG, getBoundFetch, normalizeToWrappedResponse, QueryKeys } from "@/modules/core";
import { UserImage } from "../types/user-image";
import { nextOffset } from "../utils/next-offset";

async function fetchUserImages(code: string | undefined): Promise<UserImage[]> {
  const fetchApi = getBoundFetch();
  const response = await fetchApi(CONFIG.privateApiHost + "/private-api/images", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      code,
    }),
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch images: ${response.status}`);
  }

  return response.json() as Promise<UserImage[]>;
}

export function getImagesQueryOptions(username?: string, code?: string) {
  return queryOptions({
    queryKey: QueryKeys.posts.images(username),
    queryFn: async () => {
      if (!username || !code) {
        return [];
      }
      return fetchUserImages(code);
    },
    enabled: !!username && !!code,
  });
}

export function getGalleryImagesQueryOptions(activeUsername: string | undefined, code?: string) {
  return queryOptions({
    queryKey: QueryKeys.posts.galleryImages(activeUsername),
    queryFn: async () => {
      if (!activeUsername || !code) {
        return [];
      }
      return fetchUserImages(code);
    },
    enabled: !!activeUsername && !!code,
  });
}

export function getImagesInfiniteQueryOptions(
  username: string | undefined,
  code?: string,
  limit: number = 10
) {
  return infiniteQueryOptions({
    queryKey: QueryKeys.posts.imagesInfinite(username, limit),
    queryFn: async ({ pageParam = 0 }) => {
      if (!username || !code) {
        return {
          data: [],
          pagination: {
            total: 0,
            limit,
            offset: 0,
            has_next: false,
          },
        };
      }

      const fetchApi = getBoundFetch();
      const response = await fetchApi(
        `${CONFIG.privateApiHost}/private-api/images?format=wrapped&offset=${pageParam}&limit=${limit}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            code,
          }),
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to fetch images: ${response.status}`);
      }

      const json = await response.json();
      return normalizeToWrappedResponse<UserImage>(json, limit);
    },
    initialPageParam: 0,
    getNextPageParam: (_lastPage, pages) => nextOffset(pages),
    enabled: !!username && !!code,
  });
}
