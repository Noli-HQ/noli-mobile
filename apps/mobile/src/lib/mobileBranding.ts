export type MobileStageLabel = "Dev" | "Nightly" | "Canary";

export function resolveMobileStageLabel(appVariant: unknown): MobileStageLabel | null {
  // oxlint-disable-next-line noli/no-untranslated-copy -- release channel names
  if (appVariant === "development") return "Dev";
  // oxlint-disable-next-line noli/no-untranslated-copy -- release channel names
  if (appVariant === "preview" || appVariant === "nightly") return "Nightly";
  // oxlint-disable-next-line noli/no-untranslated-copy -- release channel names
  if (appVariant === "canary") return "Canary";
  return null;
}
