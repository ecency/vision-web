export const ACTIVE_USER_COOKIE_NAME = "active_user";

// Signed-in marker shared with the main site's subdomains. Holds no account
// data, and no app code reads it: `active_user` stays the source of truth.
export const SIGNED_IN_MARKER_COOKIE_NAME = "ecy_s";

// Response header on a chat API answer given without a chat session for the
// active account (the unread badge answers 200 zeros then), value "none".
export const CHAT_SESSION_HEADER = "X-Chat-Session";
