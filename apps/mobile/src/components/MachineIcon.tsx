import { machineLookLabel } from "@noli/client-runtime/machine-icon-labels";
import type { EnvironmentMachineKind } from "@noli/contracts/environment";
import type { KnownMachineIconId } from "@noli/contracts/machineIcons";
import { MACHINE_GLYPH_STROKE, type MachineGlyphTag } from "@noli/shared/brand/machineGlyphs/glyph";
import { useMessages } from "gt-react-native";
import type { ComponentType } from "react";
import type { ColorValue } from "react-native";
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  type GProps,
  Line,
  Mask,
  Path,
  Polygon,
  Polyline,
  Rect,
} from "react-native-svg";
import { withUniwind } from "uniwind";

import { machineGlyph } from "../lib/machineIcons";
import type { AppSymbolName } from "./ui/AppSymbol";

/** For native menus, which take a symbol and not a drawing. */
export const ENVIRONMENT_MACHINE_SYMBOLS = {
  server: "server.rack",
  cloud: "cloud",
  linux: "terminal",
  desktop: "desktopcomputer",
  laptop: "laptopcomputer",
  "mac-mini": "macmini",
  "mac-studio": "macstudio",
} as const satisfies Record<EnvironmentMachineKind, AppSymbolName>;

const NODES: Record<MachineGlyphTag, ComponentType<object>> = {
  path: Path,
  rect: Rect,
  circle: Circle,
  ellipse: Ellipse,
  line: Line,
  polyline: Polyline,
  polygon: Polygon,
};

/** The icon's box, and the circle the badge clears in its lower right corner. */
const BOX = 24;
const BADGE = { size: 12, center: 18, cutout: 7.5 };

function Glyph(props: {
  readonly id: KnownMachineIconId;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}) {
  const glyph = machineGlyph(props.id);
  const [left = 0, top = 0, width = BOX] = glyph.viewBox.split(" ").map(Number);
  const scale = props.size / width;
  const paint: GProps =
    glyph.paint === "stroke"
      ? { fill: "none", stroke: "currentColor", ...MACHINE_GLYPH_STROKE }
      : glyph.strokeWidth === undefined
        ? { fill: "currentColor" }
        : { fill: "currentColor", stroke: "currentColor", strokeWidth: glyph.strokeWidth };
  return (
    <G transform={[scale, 0, 0, scale, props.x - left * scale, props.y - top * scale]} {...paint}>
      {glyph.nodes.map(([tag, attributes]) => {
        const Node = NODES[tag];
        return <Node key={`${tag} ${Object.values(attributes).join(" ")}`} {...attributes} />;
      })}
    </G>
  );
}

function MachineIconView(props: {
  readonly icon: KnownMachineIconId;
  /** Only on the large machine rows: an icon under 24 points leaves it too little room. */
  readonly badge?: KnownMachineIconId | null;
  readonly size: number;
  readonly tintColor?: ColorValue | undefined;
}) {
  const resolve = useMessages();
  const { icon, badge = null, size } = props;
  return (
    <Svg
      accessibilityLabel={machineLookLabel({ icon, badge }, resolve)}
      width={size}
      height={size}
      viewBox={`0 0 ${BOX} ${BOX}`}
      color={props.tintColor}
    >
      {badge === null ? (
        <Glyph id={icon} x={0} y={0} size={BOX} />
      ) : (
        <>
          <Defs>
            <Mask id="badge" maskUnits="userSpaceOnUse" x={0} y={0} width={BOX} height={BOX}>
              <Rect width={BOX} height={BOX} fill="white" />
              <Circle cx={BADGE.center} cy={BADGE.center} r={BADGE.cutout} fill="black" />
            </Mask>
          </Defs>
          <G mask="url(#badge)">
            <Glyph id={icon} x={0} y={0} size={BOX} />
          </G>
          <Glyph
            id={badge}
            x={BADGE.center - BADGE.size / 2}
            y={BADGE.center - BADGE.size / 2}
            size={BADGE.size}
          />
        </>
      )}
    </Svg>
  );
}

/** A machine's icon, or this device's, with the system badge in its corner when given one. */
export const MachineIcon = withUniwind(MachineIconView);
