/** Convert local Markdown link targets into paths understood by the workspace APIs. */
export function localFilePathFromHref(href: string): string | null {
  if (href.startsWith("#")) return null;
  if (/^file:\/\//i.test(href)) {
    try {
      const url = new URL(href);
      let pathname = decodeURIComponent(url.pathname);
      if (url.hostname && url.hostname.toLowerCase() !== "localhost") return `\\\\${url.hostname}${pathname.replace(/\//g, "\\")}`;
      if (/^\/[a-zA-Z]:/.test(pathname)) pathname = pathname.slice(1);
      return pathname;
    } catch {
      return null;
    }
  }
  // Markdown parsers preserve a leading slash in links written as </C:/...>.
  // On Windows that is an absolute drive path with one extra URL-style slash.
  if (/^\/[a-zA-Z]:[\\/]/.test(href)) return href.slice(1).replace(/\\/g, "/");
  if (/^[a-zA-Z]:[\\/]/.test(href) || href.startsWith("\\\\")) return href;
  // Relative workspace paths are resolved by the main process.
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)) {
    try { return decodeURIComponent(href); } catch { return href; }
  }
  return null;
}
