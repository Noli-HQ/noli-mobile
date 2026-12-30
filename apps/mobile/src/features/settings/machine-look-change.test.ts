import { describe, expect, it } from "vite-plus/test";

import { type PendingLook, shownLook, stillPending } from "./machine-look-change";

const automatic = { icon: null, badge: null };
const cat = { icon: "cat", badge: null };
const dog = { icon: "dog", badge: null };

describe("a pending look", () => {
  it("shows at once, each part apart", () => {
    expect(shownLook(cat, { badge: { value: "none" } })).toEqual({ icon: "cat", badge: "none" });
    // Automatic (null) is a choice too.
    expect(shownLook(cat, { icon: { value: null } })).toEqual(automatic);
  });

  it("keeps a quick undo while the settings catch up with the choice before it", () => {
    // Automatic, then the cat, then Automatic again: the settings still say Automatic.
    let pending: PendingLook = { icon: { value: null } };
    pending = stillPending(pending, automatic);
    // The cat arrives late, and the undo still shows.
    pending = stillPending(pending, cat);
    expect(shownLook(cat, pending)).toEqual(automatic);
    // The machine took the undo before its settings showed it.
    pending = stillPending({ icon: { value: null, taken: {} } }, cat);
    expect(shownLook(cat, pending)).toEqual(automatic);
    expect(stillPending(pending, automatic)).toEqual({});
  });

  it("gives way to what another client set after the machine took it", () => {
    const pending = stillPending({ icon: { value: "cat", taken: {} } }, automatic);
    expect(shownLook(automatic, pending)).toEqual(cat);
    expect(stillPending(pending, dog)).toEqual({});
  });

  it("is itself while nothing moves, so a render settles", () => {
    const pending = stillPending({ icon: { value: "cat", taken: {} } }, automatic);
    expect(stillPending(pending, automatic)).toBe(pending);
  });
});
