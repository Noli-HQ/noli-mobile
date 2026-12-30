import type { MachineLookSetting } from "./MachineIconPicker";

export type MachineLookSlot = keyof MachineLookSetting;

/** A choice on screen before the machine's settings say it. */
interface PendingChoice {
  readonly value: string | null;
  /** The machine took it. `from` is what its settings still said then, once seen. */
  readonly taken?: { readonly from?: string | null };
}
export type PendingLook = { readonly [Slot in MachineLookSlot]?: PendingChoice };

export const shownLook = (saved: MachineLookSetting, pending: PendingLook): MachineLookSetting => ({
  icon: pending.icon === undefined ? saved.icon : pending.icon.value,
  badge: pending.badge === undefined ? saved.badge : pending.badge.value,
});

export const withoutChoice = (pending: PendingLook, slot: MachineLookSlot): PendingLook => {
  const { [slot]: _gone, ...rest } = pending;
  return rest;
};

/**
 * The choices still ahead of the saved settings. One the machine has not answered stays, whatever
 * the settings say: they may be about to show an earlier choice. One it took goes at the settings'
 * next change, to it or to what another client set. Returns `pending` itself when nothing moved.
 */
export function stillPending(pending: PendingLook, saved: MachineLookSetting): PendingLook {
  let next = pending;
  for (const slot of ["icon", "badge"] as const) {
    const choice = pending[slot];
    if (choice?.taken === undefined) continue;
    const { from } = choice.taken;
    if (saved[slot] === choice.value || (from !== undefined && saved[slot] !== from)) {
      next = withoutChoice(next, slot);
    } else if (from === undefined) {
      next = { ...next, [slot]: { ...choice, taken: { from: saved[slot] } } };
    }
  }
  return next;
}
