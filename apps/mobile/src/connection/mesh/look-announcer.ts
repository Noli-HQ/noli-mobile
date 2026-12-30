import type { DeviceLook } from "../../lib/deviceLook";

export interface LookAnnouncer {
  /** A session opened: the machine is told now if its grant takes a look, and at each change. */
  readonly opened: (instanceId: string, takesLook: boolean) => void;
  /** The machine stopped: nothing more is sent until its next open. */
  readonly closed: (instanceId: string) => void;
  /** This device's look, once it is known and at each change. */
  readonly changed: (look: DeviceLook) => void;
}

/**
 * Tells each open machine how this device shows. One request at a time per machine; a look that
 * changes meanwhile goes after it, so the latest lands last. A failure is dropped until the
 * machine's next open.
 */
export function makeLookAnnouncer(
  send: (instanceId: string, look: DeviceLook) => Promise<unknown>,
): LookAnnouncer {
  let look: DeviceLook | null = null;
  const open = new Set<string>();
  const sending = new Set<string>();
  /** Machines due another request, in place of all that came up while one was out. */
  const due = new Set<string>();

  const announce = async (instanceId: string) => {
    due.add(instanceId);
    if (sending.has(instanceId)) return;
    sending.add(instanceId);
    while (due.delete(instanceId) && look !== null && open.has(instanceId)) {
      try {
        await send(instanceId, look);
      } catch {
        // Told again at its next open.
      }
    }
    sending.delete(instanceId);
  };

  return {
    opened: (instanceId, takesLook) => {
      if (!takesLook) {
        open.delete(instanceId);
        return;
      }
      open.add(instanceId);
      void announce(instanceId);
    },
    closed: (instanceId) => {
      open.delete(instanceId);
    },
    changed: (next) => {
      if (look?.icon === next.icon && look.badge === next.badge) return;
      look = next;
      for (const instanceId of open) void announce(instanceId);
    },
  };
}
