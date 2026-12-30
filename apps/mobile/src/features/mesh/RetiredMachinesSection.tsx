import { useGT } from "gt-react-native";

import { ListActionRow } from "../../components/ui/ListActionRow";
import { Notice } from "../../components/ui/Notice";
import { forgetRetiredEnvironment } from "../../connection/mesh/machines";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "../settings/components/SettingsSection";
import { confirmRetiredAcknowledged } from "./confirmations";
import { currentFlowEpoch } from "./browser-sign-in";
import { type MeshCommands, settled } from "./hooks";
import type { RetiredRow } from "./machine-list";
import type { Problem } from "./problems";

/** A failed command: what failed, why, and the error's own words. */
export function ProblemNotice(props: {
  readonly problem: Problem | null;
  readonly onDismiss: () => void;
}) {
  if (props.problem === null) return null;
  const { title, detail, raw } = props.problem;
  return (
    <Notice
      tone="danger"
      icon="exclamationmark.triangle"
      message={[`${title}. ${detail}`, raw].filter(Boolean).join("\n")}
      onDismiss={props.onDismiss}
    />
  );
}

/** Earlier environments kept from reset machines or unfinished Forget deletions. */
export function RetiredMachinesSection(props: {
  readonly retired: readonly RetiredRow[];
  readonly commands: MeshCommands;
  readonly onForgotten: (message: string, startEpoch: number) => void;
}) {
  const gt = useGT();
  const forget = useAtomCommand(forgetRetiredEnvironment, "mesh forget retired environment");
  if (props.retired.length === 0) return null;

  const names = new Map<string, number>();
  for (const retired of props.retired) {
    names.set(retired.machineName, (names.get(retired.machineName) ?? 0) + 1);
  }
  const shown = (retired: RetiredRow): RetiredRow =>
    (names.get(retired.machineName) ?? 0) > 1
      ? {
          ...retired,
          machineName: `${retired.machineName} (${retired.environmentId.slice(0, 12)})`,
        }
      : retired;

  return (
    <SettingsSection
      title={
        props.retired.every((retired) => retired.deleting === true)
          ? gt`Unfinished deletions`
          : gt`Reset machines`
      }
      footer={
        props.retired.every((retired) => retired.deleting === true)
          ? gt`A deletion you confirmed has not finished yet. Tap it to try again.`
          : gt`This device keeps what it cached from a machine's earlier environment until you let it go.`
      }
    >
      {props.retired.map(shown).map((retired) => {
        const acknowledge = async (startEpoch: number) => {
          const outcome = await settled(
            forget({ instanceId: retired.instanceId, environmentId: retired.environmentId }),
          );
          props.onForgotten(
            outcome === "takenOver"
              ? gt`${{ machine: retired.machineName }} took that environment back meanwhile, so nothing was deleted.`
              : outcome === "changed"
                ? gt`That environment changed meanwhile, so nothing was deleted.`
                : retired.deleting === true
                  ? gt`What this device kept from ${{ machine: retired.machineName }} is deleted.`
                  : gt`What this device kept from before ${{ machine: retired.machineName }} was reset is deleted.`,
            startEpoch,
          );
        };
        return (
          <ListActionRow
            key={retired.environmentId}
            icon="exclamationmark.triangle"
            label={
              retired.deleting === true
                ? gt`Still deleting what this device kept from ${{ machine: retired.machineName }}`
                : gt`${{ machine: retired.machineName }} was reset`
            }
            description={
              retired.deleting === true
                ? gt`Try again`
                : gt`Delete what this device kept from before`
            }
            loading={props.commands.busy === "forget"}
            disabled={props.commands.busy !== null}
            onPress={() => {
              const startEpoch = currentFlowEpoch();
              if (retired.deleting === true) {
                void props.commands.run("forget", () => acknowledge(startEpoch));
              } else {
                void props.commands.run("forget", () =>
                  confirmRetiredAcknowledged(
                    retired,
                    () => void props.commands.run("forget", () => acknowledge(startEpoch)),
                  ),
                );
              }
            }}
          />
        );
      })}
    </SettingsSection>
  );
}
