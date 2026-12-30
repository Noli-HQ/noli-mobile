import { describe, expect, it } from "vite-plus/test";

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
      { id: "ProjectDonate", label: "Buy me a coffee" },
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
    { query: "kofi", expected: [[null, ["Buy me a coffee"]]] },
    {
      query: "server settings",
      expected: [["Server settings", ["Provider accounts", "Source control & issues"]]],
    },
  ])("$query", ({ query, expected }) => {
    expect(visible(query)).toEqual(expected);
  });
});
