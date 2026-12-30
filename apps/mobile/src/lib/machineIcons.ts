import {
  MACHINE_ICON_GROUP_LABELS,
  matchMachineIcons,
} from "@noli/client-runtime/machine-icon-labels";
import {
  isMachineBadge,
  isServerMachineIcon,
  type KnownMachineIconId,
  MACHINE_ICONS,
  type MachineIconGroup,
} from "@noli/contracts/machineIcons";
import { cloudsGlyphs } from "@noli/shared/brand/machineGlyphs/clouds";
import { funGlyphs } from "@noli/shared/brand/machineGlyphs/fun";
import type { MachineGlyph } from "@noli/shared/brand/machineGlyphs/glyph";
import { hardwareGlyphs } from "@noli/shared/brand/machineGlyphs/hardware";
import { linuxGlyphs } from "@noli/shared/brand/machineGlyphs/linux";
import { makersGlyphs } from "@noli/shared/brand/machineGlyphs/makers";
import { mobileGlyphs } from "@noli/shared/brand/machineGlyphs/mobile";
import { rolesGlyphs } from "@noli/shared/brand/machineGlyphs/roles";
import { systemsGlyphs } from "@noli/shared/brand/machineGlyphs/systems";
import { virtualGlyphs } from "@noli/shared/brand/machineGlyphs/virtual";
import { msg, type Msg } from "gt-react-native";

import type { MessageResolver } from "../i18n/messages";

// Metro cannot resolve a computed import, so every group is a static one.
const GLYPHS = {
  hardware: hardwareGlyphs,
  systems: systemsGlyphs,
  linux: linuxGlyphs,
  virtual: virtualGlyphs,
  clouds: cloudsGlyphs,
  makers: makersGlyphs,
  roles: rolesGlyphs,
  fun: funGlyphs,
  mobile: mobileGlyphs,
} satisfies Record<MachineIconGroup, Readonly<Record<string, MachineGlyph>>>;

const FALLBACK_GLYPH = hardwareGlyphs.server!;

/** An icon's drawing; one missing from the drawings is a server, never an empty space. */
export const machineGlyph = (id: KnownMachineIconId): MachineGlyph =>
  GLYPHS[MACHINE_ICONS[id].group][id] ?? FALLBACK_GLYPH;

/** A device picks from its own shapes first, then from every icon a machine has. */
const GROUPS: ReadonlyArray<readonly [MachineIconGroup, string | Msg]> = [
  ["mobile", msg("Phones and tablets")],
  ...MACHINE_ICON_GROUP_LABELS,
];

/** Whose icon is picked: phone icons are only ever offered to this device. */
export type MachineIconOwner = "machine" | "device";

export interface MachineIconSection {
  readonly group: MachineIconGroup;
  readonly title: string;
  readonly icons: ReadonlyArray<KnownMachineIconId>;
}

/** The icons, or the badges, to pick from by group, narrowed by a search. */
export function machineIconSections(input: {
  readonly slot: "icon" | "badge";
  readonly owner: MachineIconOwner;
  readonly query: string;
  readonly resolve: MessageResolver;
}): ReadonlyArray<MachineIconSection> {
  const offered = (id: KnownMachineIconId) => {
    if (input.owner === "machine" && !isServerMachineIcon(id)) return false;
    // Android is a badge only: a phone's own icon is its shape.
    return input.slot === "badge" ? isMachineBadge(id) : id !== "android";
  };
  const found = matchMachineIcons(input.query, input.resolve).filter(offered);
  return GROUPS.flatMap(([group, title]) => {
    const icons = found.filter((id) => MACHINE_ICONS[id].group === group);
    return icons.length === 0 ? [] : [{ group, title: input.resolve(title), icons }];
  });
}
