import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@noli/client-runtime/state/runtime";
import { AuthSettingsWriteScope } from "@noli/contracts/auth";
import type { EnvironmentId } from "@noli/contracts/baseSchemas";
import type { StaticScreenProps } from "@react-navigation/native";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import { useRef, useState } from "react";

import { AUTOMATIC_DEVICE_LOOK } from "../../lib/deviceLook";
import { detectedDeviceLook } from "../../state/device-look";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { MachineIconPicker, type MachineLookSetting } from "./MachineIconPicker";
import {
  type MachineLookSlot,
  type PendingLook,
  shownLook,
  stillPending,
  withoutChoice,
} from "./machine-look-change";

/** A machine's icon and badge, saved in its own settings. */
export function SettingsMachineIconRouteScreen({
  route,
}: StaticScreenProps<{ readonly environmentId: EnvironmentId }>) {
  const { environmentId } = route.params;
  return <MachineIconScreen key={environmentId} environmentId={environmentId} />;
}

function MachineIconScreen({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const presentation = useAtomValue(environmentPresentations.presentationAtom(environmentId));
  const canWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const update = useAtomCommand(serverEnvironment.updateSettings, "machine icon update");
  const saved: MachineLookSetting = {
    icon: config?.settings.environmentIcon ?? null,
    badge: config?.settings.environmentBadge ?? null,
  };
  const [stored, setPending] = useState<PendingLook>({});
  const pending = stillPending(stored, saved);
  if (pending !== stored) setPending(pending);
  const [error, setError] = useState<string | null>(null);
  /** The newest request for each part: an older one's answer changes nothing on screen. */
  const latest = useRef({ icon: 0, badge: 0 });

  const change = async (slot: MachineLookSlot, value: string | null) => {
    const request = ++latest.current[slot];
    setError(null);
    setPending((current) => ({ ...current, [slot]: { value } }));
    const result = await update({
      environmentId,
      input: {
        patch: slot === "icon" ? { environmentIcon: value } : { environmentBadge: value },
      },
    });
    if (latest.current[slot] !== request) return;
    if (AsyncResult.isSuccess(result)) {
      setPending((current) => ({ ...current, [slot]: { value, taken: {} } }));
      return;
    }
    setPending((current) => withoutChoice(current, slot));
    if (!isAtomCommandInterrupted(result)) {
      const cause = squashAtomCommandFailure(result);
      setError(
        gt`The icon was not changed. ${{ reason: cause instanceof Error ? cause.message : String(cause) }}`,
      );
    }
  };

  return (
    <MachineIconPicker
      owner="machine"
      setting={shownLook(saved, pending)}
      detected={{
        detected: config?.detectedMachine,
        detectedKind: config?.environment.platform.machine,
      }}
      locked={
        presentation?.connection.phase !== "connected"
          ? gt`Connect to this machine to change its icon.`
          : config?.environment.capabilities.machineIcons !== true
            ? gt`Update Noli on this machine to change its icon.`
            : !canWrite
              ? gt`This device cannot change this machine's settings.`
              : null
      }
      error={error}
      onDismissError={() => setError(null)}
      onChange={(slot, value) => void change(slot, value)}
    />
  );
}

/** This device's own icon and badge, kept on it and told to the machines it is paired with. */
export function SettingsDeviceIconRouteScreen() {
  const gt = useGT();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const save = useAtomCommand(saveMobilePreferences, "device icon save");
  const [failed, setFailed] = useState(false);
  /** The newest save for each part: a failed icon is told even when a badge was saved since. */
  const latest = useRef({ icon: 0, badge: 0 });
  const ready = AsyncResult.isSuccess(preferences);
  return (
    <MachineIconPicker
      owner="device"
      setting={(ready ? preferences.value.deviceLook : undefined) ?? AUTOMATIC_DEVICE_LOOK}
      detected={{ detected: detectedDeviceLook }}
      disabled={!ready}
      locked={
        AsyncResult.isFailure(preferences) ? gt`This device's settings cannot be read now.` : null
      }
      error={failed ? gt`The icon was not changed. Try again.` : null}
      onDismissError={() => setFailed(false)}
      onChange={(slot, value) => {
        const request = ++latest.current[slot];
        setFailed(false);
        void save({
          transform: (current) => ({
            deviceLook: { ...AUTOMATIC_DEVICE_LOOK, ...current.deviceLook, [slot]: value },
          }),
        }).then((result) => {
          if (AsyncResult.isSuccess(result) || isAtomCommandInterrupted(result)) return;
          if (latest.current[slot] === request) setFailed(true);
        });
      }}
    />
  );
}
