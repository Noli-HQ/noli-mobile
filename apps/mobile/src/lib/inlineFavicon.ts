const INLINE_IMAGE = /^data:image\//i;

/**
 * The icon a tool row may draw: only an image the row itself carries. A remote one would be a
 * request to that website from this device, which Noli's shared `toolActivityFaviconUrl` makes.
 */
export function inlineFavicon(
  icon: { readonly light?: string | undefined; readonly dark?: string | undefined },
  appearance: "light" | "dark",
): string | null {
  const inline = (url: string | undefined) => (url && INLINE_IMAGE.test(url) ? url : null);
  return (appearance === "dark" ? inline(icon.dark) : null) ?? inline(icon.light);
}
