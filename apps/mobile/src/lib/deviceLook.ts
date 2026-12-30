import {
  type KnownMachineIconId,
  machineBadgeOf,
  MachineBadgeSetting,
  machineIconOf,
  MachineIconId,
} from "@noli/contracts/machineIcons";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";

/** How this phone or tablet shows on the user's machines. */
export interface DeviceLook {
  readonly icon: KnownMachineIconId;
  readonly badge: KnownMachineIconId | null;
}

/** The user's own choice, kept on this device only. As in a machine's settings, null is automatic. */
export const DeviceLookOverride = Schema.Struct({
  icon: Schema.NullOr(MachineIconId),
  badge: Schema.NullOr(MachineBadgeSetting),
});
export type DeviceLookOverride = typeof DeviceLookOverride.Type;

export const AUTOMATIC_DEVICE_LOOK: DeviceLookOverride = { icon: null, badge: null };

export function detectDeviceLook(device: {
  readonly os: string;
  readonly tablet: boolean;
}): DeviceLook {
  return device.os === "ios"
    ? { icon: device.tablet ? "ipad" : "iphone", badge: "apple" }
    : { icon: device.tablet ? "android-tablet" : "android-phone", badge: "android" };
}

export const resolveDeviceLook = (
  detected: DeviceLook,
  override: DeviceLookOverride = AUTOMATIC_DEVICE_LOOK,
): DeviceLook => ({
  icon: machineIconOf({ ...override, detected }),
  badge: machineBadgeOf({ ...override, detected }),
});

/** The device's look; null until the stored choice is read, so a default never stands in for it. */
export const makeDeviceLookAtom = (
  detected: DeviceLook,
  preferences: Atom.Atom<
    AsyncResult.AsyncResult<{ readonly deviceLook?: DeviceLookOverride }, unknown>
  >,
) =>
  Atom.make((get): DeviceLook | null => {
    const stored = get(preferences);
    return AsyncResult.isSuccess(stored)
      ? resolveDeviceLook(detected, stored.value.deviceLook)
      : null;
  }).pipe(Atom.withLabel("mobile:device-look"));
