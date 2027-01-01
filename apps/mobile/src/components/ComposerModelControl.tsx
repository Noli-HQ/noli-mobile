import { formatModelSlugName } from "@noli/shared/model";
import type { ModelSelection } from "@noli/contracts/modelSelection";
import type { ProviderDriverKind } from "@noli/contracts/providerInstance";
import { useGT, useMessages } from "gt-react-native";
import {
  buildTraitsTriggerDisplay,
  getPromptControlledTraits,
  getDescriptorStringValue,
  isReasoningSelect,
} from "@noli/client-runtime/model-traits";
import { View } from "react-native";
import type { ModelOption } from "../lib/modelOptions";
import { resolveProviderOptionDescriptors } from "../lib/providerOptions";
import { AppText as Text } from "./ui/AppText";
import { EffortGlyph } from "./brand/EffortMeter";
import { ComposerInlineControl } from "./ComposerToolbar";
import { ProviderIcon, ProviderInstanceIcon, providerInstanceNameLabel } from "./ProviderIcon";
import { SymbolView } from "./ui/AppSymbol";

export function ComposerModelControl(props: {
  readonly modelOption: ModelOption | null;
  readonly selection: ModelSelection | null;
  readonly provider: ProviderDriverKind | undefined;
  readonly reportedSelection?: ModelSelection | null | undefined;
  readonly prompt: string;
  readonly surfaceColor: string;
  readonly disabled?: boolean;
  readonly size?: "regular" | "large";
  readonly iconOnly?: boolean;
  /** Auto chooses the model: the chip says so, with no model or effort of its own. */
  readonly auto?: boolean;
  /** The next message plans first; the chip names it after the effort, as on the desktop. */
  readonly planFirst?: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  if (props.auto) {
    const auto = gt({ context: "model picker choice where the server chooses the model" })`Auto`;
    return (
      <ComposerInlineControl
        accessibilityLabel={`${gt`Model and reasoning settings`}, ${auto}`}
        size={props.size}
        disabled={props.disabled}
        emphasized
        renderIcon={(size) => (
          <SymbolView name="wand.and.stars" size={size} tintColorClassName="accent-icon" />
        )}
        label={auto}
        iconOnly={props.iconOnly}
        maxWidth="100%"
        onPress={props.onPress}
      />
    );
  }
  const descriptors = resolveProviderOptionDescriptors({
    capabilities: props.modelOption?.capabilities,
    selections: props.selection?.options,
  });
  const promptTraits = getPromptControlledTraits(descriptors, props.prompt);
  const reasoning = descriptors.find(isReasoningSelect);
  const level =
    reasoning &&
    promptTraits.ultrathinkPromptControlled &&
    promptTraits.primarySelectDescriptor === reasoning
      ? "ultrathink"
      : getDescriptorStringValue(reasoning ?? null, props.selection, props.reportedSelection);
  const effort =
    reasoning && level ? (
      <EffortGlyph descriptor={reasoning} level={level} size={props.size === "large" ? 18 : 16} />
    ) : null;
  const traitsSummary = props.provider
    ? buildTraitsTriggerDisplay(
        {
          descriptors,
          primarySelectDescriptorId: promptTraits.primarySelectDescriptor?.id ?? null,
          ultrathinkPromptControlled: promptTraits.ultrathinkPromptControlled,
          modelSelection: props.selection,
          reportedModelSelection: props.reportedSelection,
        },
        m,
      ).label
    : "";
  const summary = [traitsSummary, props.planFirst ? gt`Plan first` : null]
    .filter(Boolean)
    .join(", ");
  const badge = props.modelOption?.providerBadge;
  const label =
    props.modelOption?.label ??
    (props.selection
      ? formatModelSlugName(props.selection.model, { keepContextSize: true })
      : gt`Choose model`);
  const providerNameLabel = badge
    ? providerInstanceNameLabel({
        provider: props.modelOption?.providerDriver,
        iconUrl: props.modelOption?.providerIconUrl,
        displayName: badge.displayName,
        showBadge: badge.showBadge,
      })
    : null;
  const shortLabel = props.modelOption?.shortName ?? label;
  const suffixLine = providerNameLabel
    ? `${shortLabel}${summary ? ` · ${summary}` : ""}`
    : summary || null;
  const suffixText =
    suffixLine === null ? null : (
      <Text
        className={
          props.size === "large" ? "text-sm text-foreground-muted" : "text-xs text-foreground-muted"
        }
        numberOfLines={1}
      >
        {suffixLine}
      </Text>
    );
  return (
    <ComposerInlineControl
      accessibilityLabel={[
        gt`Model and reasoning settings`,
        label,
        badge?.showBadge ? badge.displayName : null,
        summary,
      ]
        .filter(Boolean)
        .join(", ")}
      size={props.size}
      disabled={props.disabled}
      emphasized
      renderIcon={(size) =>
        badge?.showBadge ? (
          <ProviderInstanceIcon
            iconUrl={props.modelOption?.providerIconUrl}
            provider={props.modelOption?.providerDriver ?? props.provider}
            model={props.modelOption?.slug ?? props.selection?.model}
            displayName={badge.displayName}
            badgeText={badge.badgeText}
            accentColor={badge.accentColor}
            showBadge
            surfaceColor={props.surfaceColor}
            size={size}
          />
        ) : (
          <ProviderIcon
            displayName={props.modelOption?.providerLabel}
            iconUrl={props.modelOption?.providerIconUrl}
            provider={props.modelOption?.providerDriver ?? props.provider}
            model={props.modelOption?.slug ?? props.selection?.model}
            size={size}
          />
        )
      }
      label={providerNameLabel ?? shortLabel}
      labelEllipsizeMode={providerNameLabel ? "middle" : undefined}
      iconOnly={props.iconOnly}
      iconOnlyMark={
        props.planFirst ? (
          <SymbolView
            name="checklist"
            size={props.size === "large" ? 14 : 12}
            tintColorClassName="accent-icon"
          />
        ) : (
          effort
        )
      }
      suffixWidth={providerNameLabel ? 96 : undefined}
      suffix={
        suffixText === null ? (
          effort
        ) : props.planFirst || effort ? (
          // The mark leads, so a cut-off line still shows the next message plans first.
          <View className="min-w-0 flex-row items-center gap-1">
            {props.planFirst ? (
              <SymbolView
                name="checklist"
                size={props.size === "large" ? 14 : 12}
                tintColorClassName="accent-icon"
              />
            ) : null}
            {effort}
            <View className="min-w-0 shrink">{suffixText}</View>
          </View>
        ) : (
          suffixText
        )
      }
      maxWidth="100%"
      onPress={props.onPress}
    />
  );
}
