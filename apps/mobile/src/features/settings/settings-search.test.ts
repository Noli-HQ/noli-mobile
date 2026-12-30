import { mSource } from "gt-react-native";
import { describe, expect, it } from "vite-plus/test";

import deCatalog from "../../i18n/translations/de.json";
import enCatalog from "../../i18n/translations/en.json";
import type { MessageResolver } from "../../i18n/messages";
import { filterSettingsSections } from "./settings-search";

const SECTIONS = [
  { rows: [{ id: "usage", label: "Usage" }] },
  {
    title: "Connections",
    rows: [
      { id: "account", label: "Noli Account" },
      { id: "SettingsEnvironments", label: "Noli Mesh" },
    ],
  },
  {
    rows: [
      { id: "SettingsLabs", label: "Labs" },
      { id: "SettingsAbout", label: "About" },
      { id: "ProjectGitHub", label: "Fork me on GitHub" },
    ],
  },
  {
    title: "Interface",
    rows: [
      { id: "SettingsAppearance", label: "Appearance" },
      { id: "SettingsFollowUp", label: "Chat" },
      { id: "SettingsKeyboard", label: "Keyboard" },
      { id: "SettingsVoice", label: "Voice" },
    ],
  },
  { title: "Code", rows: [{ id: "SettingsProjectOverview", label: "Projects" }] },
  {
    title: "Server settings",
    rows: [
      { id: "SettingsProviderAccounts", label: "Provider accounts" },
      { id: "SettingsEnvironmentSourceControl", label: "Source control & issues" },
    ],
  },
];

function visible(query: string) {
  return filterSettingsSections(SECTIONS, query).map((section) => [
    section.title ?? null,
    section.rows.map((row) => row.label),
  ]);
}

describe("filterSettingsSections", () => {
  it.each([
    {
      query: "",
      expected: SECTIONS.map((section) => [
        section.title ?? null,
        section.rows.map((row) => row.label),
      ]),
    },
    { query: "appear", expected: [["Interface", ["Appearance"]]] },
    { query: "dark mode", expected: [["Interface", ["Appearance"]]] },
    { query: "vibration", expected: [["Interface", ["Chat"]]] },
    { query: "haptics", expected: [["Interface", ["Chat"]]] },
    { query: "read aloud", expected: [["Interface", ["Voice"]]] },
    // The Providers page holds Automatic selection and Prewalk.
    { query: "auto effort", expected: [["Server settings", ["Provider accounts"]]] },
    { query: "auto for new threads", expected: [["Server settings", ["Provider accounts"]]] },
    { query: "prewalk", expected: [["Server settings", ["Provider accounts"]]] },
    { query: "implement on", expected: [["Server settings", ["Provider accounts"]]] },
    { query: "headscale", expected: [["Connections", ["Noli Mesh"]]] },
    { query: "local network", expected: [["Connections", ["Noli Mesh"]]] },
    { query: "friends", expected: [[null, ["Labs"]]] },
    { query: "mesh core", expected: [[null, ["About"]]] },
    { query: "github", expected: [[null, ["Fork me on GitHub"]]] },
    { query: "source code", expected: [[null, ["Fork me on GitHub"]]] },
    { query: "kofi", expected: [] },
    { query: "buy me a coffee", expected: [] },
    {
      query: "server settings",
      expected: [["Server settings", ["Provider accounts", "Source control & issues"]]],
    },
  ])("$query", ({ query, expected }) => {
    expect(visible(query)).toEqual(expected);
  });

  it("matches localized search keywords and labels from shipped non-English catalogs", () => {
    const deByEnglish = new Map<string, string>();
    for (const [key, english] of Object.entries(enCatalog)) {
      const translated = (deCatalog as Record<string, unknown>)[key];
      if (typeof english === "string" && typeof translated === "string") {
        deByEnglish.set(english, translated);
      }
    }
    const resolveDe = ((message, values) => {
      const source = mSource(message, values);
      return typeof source === "string" ? (deByEnglish.get(source) ?? source) : source;
    }) as MessageResolver;

    const germanSections = [
      {
        rows: [
          { id: "SettingsAbout", label: "Info" },
          { id: "ProjectGitHub", label: deCatalog["2952099dc83453bd"] },
        ],
      },
    ];

    expect(deCatalog["3e3bd3c86c9af68b"]).toBe("quellcode");
    expect(deCatalog["0ed4ffa556327542"]).toBe("mesh-kern");
    expect(deCatalog["2952099dc83453bd"]).toBe("Forke mich auf GitHub");

    expect(
      filterSettingsSections(germanSections, "quellcode", resolveDe).map((section) =>
        section.rows.map((row) => row.label),
      ),
    ).toEqual([["Forke mich auf GitHub"]]);
    expect(
      filterSettingsSections(germanSections, "mesh-kern", resolveDe).map((section) =>
        section.rows.map((row) => row.label),
      ),
    ).toEqual([["Info"]]);
    expect(
      filterSettingsSections(germanSections, "mesh core", resolveDe).map((section) =>
        section.rows.map((row) => row.label),
      ),
    ).toEqual([["Info"]]);
  });
});
