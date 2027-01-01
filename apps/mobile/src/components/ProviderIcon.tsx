import { Image } from "expo-image";
import { Defs, LinearGradient, Path, Stop, Svg } from "react-native-svg";
import { View } from "react-native";
import {
  normalizeProviderAccentColor,
  providerAccentForegroundColor,
  providerInstanceInitials,
  providerInstanceGlyphs,
  providerInstanceTabMetrics,
} from "@noli/client-runtime/state/provider-instance-display";
import { useId } from "react";

export { providerInstanceNameLabel } from "@noli/client-runtime/state/thread-provider-instance";
import { useAppearancePreferences } from "../features/settings/appearance/AppearancePreferencesProvider";
import { AppText as Text } from "./ui/AppText";
import { cn } from "../lib/cn";
import { providerMark, type ProviderIdentity } from "../lib/providerIdentity";

type ProviderIconProps = ProviderIdentity & {
  readonly displayName?: string | undefined;
  readonly iconUrl?: string | null | undefined;
  readonly size?: number;
  /** On a lit row the whole mark takes the text color: its own colors could vanish there. */
  readonly onLitRow?: boolean | undefined;
};

function AcpRegistryFallbackIcon(props: { readonly color: string; readonly size: number }) {
  return (
    <Svg width={props.size} height={props.size} viewBox="0 0 576 220" fill="none">
      <Path
        fill={props.color}
        d="M568.003 115.821 517.278 27.966C507.183 10.482 489.084.023 468.894.023c-20.167 0-38.22 10.413-48.338 27.852L343.251 161.75H242.755c-6.525 0-12.369-3.365-15.62-9.004-3.274-5.639-3.274-12.369 0-18.03l50.726-87.855c3.251-5.639 9.094-9.027 15.62-9.027 6.525 0 12.346 3.365 15.62 9.027l3.024 5.229a6.81 6.81 0 0 0 5.911 3.411c2.433 0 4.707-1.319 5.912-3.433l13.437-23.555c1.41-2.479 1.137-5.571-.682-7.753C325.699 7.57 309.874 0 293.322 0c-.66 0-1.319 0-2.001.045-19.281.705-36.561 11.141-46.247 27.898l-44.859 77.714-44.405-76.509C145.465 11.209 126.594.023 106.608.023c-.659 0-1.319 0-2.001.045-19.28.705-36.56 11.141-46.246 27.898L7.658 115.821c-13.915 24.078-8.526 52.999 13.392 71.938 8.844 7.663 20.554 11.869 32.968 11.869h94.63c2.433 0 4.684-1.296 5.912-3.411l13.96-24.191a6.81 6.81 0 0 0 0-6.821c-1.228-2.115-3.479-3.411-5.912-3.411H56.042c-6.526 0-12.369-3.365-15.62-9.004-3.275-5.638-3.275-12.368 0-18.03l50.725-87.854c3.252-5.639 9.095-9.027 15.62-9.027 6.526 0 12.346 3.365 15.62 9.027l72.439 125.62c.205.364.432.682.705 1 3.229 5.139 7.299 9.959 12.255 14.256 8.845 7.662 20.554 11.869 32.968 11.869h80.67l-5.843 10.118a6.81 6.81 0 0 0 0 6.821c1.228 2.114 3.478 3.41 5.911 3.41h27.944c2.432 0 4.683-1.296 5.911-3.41l9.049-15.689 2.774-4.433.114-.205 85.99-149.334c3.251-5.639 9.095-9.027 15.62-9.027 6.526 0 12.369 3.365 15.62 9.027l50.726 87.855c3.251 5.639 3.274 12.391 0 18.03-3.252 5.639-9.095 9.027-15.62 9.027H418.669c-2.433 0-4.684 1.296-5.912 3.41l-13.983 24.192a6.81 6.81 0 0 0 0 6.821c1.228 2.114 3.479 3.41 5.912 3.41H518.21c21.6 0 41.085-11.436 50.816-29.83 9.027-17.053 8.64-37.22-1.045-54Z"
      />
    </Svg>
  );
}

export function ProviderIcon(props: ProviderIconProps) {
  const { themeAppearance, themeVariables } = useAppearancePreferences();
  const isDarkMode = themeAppearance === "dark";
  const gradientId = useId();
  const size = props.size ?? 16;
  const litInk = props.onLitRow ? themeVariables["--color-instrument-lit-foreground"] : undefined;
  const mono = litInk ?? (isDarkMode ? "#e5e5e5" : "#171717");

  const packageIcon = providerMark(props);
  if (!packageIcon && props.provider === "antigravity") {
    return (
      <Image
        cachePolicy="memory"
        source={require("../../assets/antigravity.png")}
        style={{ width: size, height: size }}
        contentFit="contain"
        tintColor={litInk}
      />
    );
  }
  if (!packageIcon && (props.provider === "acpRegistry" || props.provider === "localAcp")) {
    // Its registry icon would come from the registry's CDN, a third-party host (section 10.1).
    return <AcpRegistryFallbackIcon color={mono} size={size} />;
  }

  if (packageIcon) {
    const themeFill = (fill: { readonly light: string; readonly dark: string }) =>
      litInk ?? (isDarkMode ? fill.dark : fill.light);
    return (
      <Svg width={size} height={size} viewBox={packageIcon.viewBox} fill="none">
        <Defs>
          {packageIcon.paths.map((path, index) =>
            path.gradient ? (
              <LinearGradient
                key={path.d}
                id={`${gradientId}-${index}`}
                x1={path.gradient.x1}
                y1={path.gradient.y1}
                x2={path.gradient.x2}
                y2={path.gradient.y2}
                gradientUnits="userSpaceOnUse"
              >
                {path.gradient.stops.map((stop) => (
                  <Stop key={stop.offset} offset={stop.offset} stopColor={stop.color} />
                ))}
              </LinearGradient>
            ) : null,
          )}
        </Defs>
        {packageIcon.paths.map((path, index) =>
          litInk && path.hiddenInOneColor ? null : (
            <Path
              key={path.d}
              d={path.d}
              fillRule={path.fillRule}
              fill={
                path.gradient && !litInk
                  ? `url(#${gradientId}-${index})`
                  : themeFill(path.fill ?? packageIcon.fill)
              }
            />
          ),
        )}
      </Svg>
    );
  }

  const custom = props.provider === "openaiCompatible";
  const initials = providerInstanceInitials(props.displayName ?? props.provider ?? "") || "?";
  return (
    <View
      className={cn(
        "items-center justify-center",
        custom && "rounded-md border border-border bg-card",
      )}
      style={{ width: size, height: size }}
    >
      <Text
        className={cn("font-noli-semibold", props.onLitRow && "text-instrument-lit-foreground")}
        allowFontScaling={false}
        adjustsFontSizeToFit
        numberOfLines={1}
        style={{ fontSize: Math.max(9, size * 0.55), lineHeight: size, includeFontPadding: false }}
      >
        {custom && size < 18 ? providerInstanceGlyphs(initials)[0] : initials}
      </Text>
      {custom && size >= 18 ? (
        <View className="absolute -bottom-1 -right-1 rounded-full bg-card p-0.5">
          <ProviderIcon provider="openai" size={8} />
        </View>
      ) : null}
    </View>
  );
}

export function ProviderInstanceIcon(
  props: ProviderIconProps & {
    readonly displayName: string;
    readonly accentColor?: string | undefined;
    readonly showBadge?: boolean | undefined;
    readonly badgeText?: string | undefined;
    readonly surfaceColor?: string | undefined;
    readonly surfaceClassName?: string;
  },
) {
  const accentColor = normalizeProviderAccentColor(props.accentColor);
  const tab = providerInstanceTabMetrics(props.size ?? 16);
  const showBadge =
    props.showBadge && (props.provider !== "openaiCompatible" || providerMark(props) !== undefined);
  return (
    <View
      className="shrink-0 flex-row items-end"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <ProviderIcon {...props} />
      {showBadge ? (
        <View
          pointerEvents="none"
          className={cn(
            !accentColor && "bg-subtle-strong",
            !props.surfaceColor && (props.surfaceClassName ?? "border-screen"),
          )}
          style={{
            marginLeft: -tab.overlap - tab.ring,
            marginBottom: -tab.drop - tab.ring,
            borderRadius: tab.borderRadius + tab.ring,
            borderWidth: tab.ring,
            paddingHorizontal: tab.paddingHorizontal,
            ...(props.surfaceColor ? { borderColor: props.surfaceColor } : {}),
            ...(accentColor ? { backgroundColor: accentColor } : {}),
          }}
        >
          <Text
            allowFontScaling={false}
            className="font-noli-bold"
            style={{
              fontSize: tab.fontSize,
              lineHeight: tab.height,
              includeFontPadding: false,
              ...(accentColor ? { color: providerAccentForegroundColor(accentColor) } : {}),
            }}
          >
            {props.badgeText ?? providerInstanceInitials(props.displayName)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
