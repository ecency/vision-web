import * as ls from "@/utils/local-storage";

// Kept for each account of the browser: whoever else uses it, signed out too, still gets the covers.
const key = (username: string) => `nsfw_${username}`;

export const showsNsfw = (username?: string) => !!username && ls.get(key(username)) === true;

export const saveShowsNsfw = (username: string, shows: boolean) => ls.set(key(username), shows);
