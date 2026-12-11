const GOOGLE_SEARCH_URL = "https://www.google.com/search?q=";

/** Resolve an address-bar entry as an HTTP(S) URL or a Google search query. */
export function resolveBrowserTarget(value: string): string | null {
  const input = value.trim();
  if (!input) return null;

  if (/^https?:\/\//i.test(input)) {
    try {
      const url = new URL(input);
      return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
    } catch {
      return null;
    }
  }

  const looksLikeHost = !/\s/.test(input) && (
    /^(?:localhost|(?:[\w-]+\.)+[a-z\d-]{2,})(?::\d{1,5})?(?:[/?#].*)?$/i.test(input)
    || /^\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?(?:[/?#].*)?$/.test(input)
  );
  if (/^[a-z][a-z\d+.-]*:/i.test(input) && !looksLikeHost) return null;
  if (looksLikeHost) {
    try { return new URL(`https://${input}`).href; }
    catch { /* treat malformed address text as a search query */ }
  }

  return `${GOOGLE_SEARCH_URL}${encodeURIComponent(input)}`;
}
