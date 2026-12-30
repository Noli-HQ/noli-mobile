import { describe, expect, it } from "vite-plus/test";

import type { DeviceLook } from "../../lib/deviceLook";
import { makeLookAnnouncer } from "./look-announcer";

const phone: DeviceLook = { icon: "iphone", badge: "apple" };
const cat: DeviceLook = { icon: "cat", badge: null };
const dog: DeviceLook = { icon: "dog", badge: null };

/** An announcer whose requests stay out until `answer` or `fail` ends the oldest one. */
function harness() {
  const sent: Array<readonly [string, string]> = [];
  const out: Array<{ readonly resolve: () => void; readonly reject: (error: Error) => void }> = [];
  const announcer = makeLookAnnouncer((instanceId, look) => {
    sent.push([instanceId, look.icon]);
    return new Promise<void>((resolve, reject) => out.push({ resolve, reject }));
  });
  /** The announcer goes on a few promise turns after an answer. */
  const settle = async () => {
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  };
  return {
    announcer,
    sent,
    answer: () => (out.shift()?.resolve(), settle()),
    fail: () => (out.shift()?.reject(new Error("unavailable")), settle()),
  };
}

describe("makeLookAnnouncer", () => {
  it("tells a machine that takes a look, and never one that does not", () => {
    const { announcer, sent } = harness();
    announcer.changed(phone);
    announcer.opened("a", true);
    announcer.opened("b", false);
    announcer.changed(cat);
    expect(sent).toEqual([["a", "iphone"]]);
  });

  it("waits for the look to be read, then tells the machines already open", () => {
    const { announcer, sent } = harness();
    announcer.opened("a", true);
    expect(sent).toEqual([]);
    announcer.changed(phone);
    expect(sent).toEqual([["a", "iphone"]]);
  });

  it("sends one at a time per machine, the latest look last", async () => {
    const { announcer, sent, answer } = harness();
    announcer.changed(phone);
    announcer.opened("a", true);
    announcer.changed(cat);
    announcer.changed(dog);
    expect(sent).toEqual([["a", "iphone"]]);
    await answer();
    expect(sent).toEqual([
      ["a", "iphone"],
      ["a", "dog"],
    ]);
    await answer();
    expect(sent).toHaveLength(2);
  });

  it("does not hold one machine up for another", () => {
    const { announcer, sent } = harness();
    announcer.changed(phone);
    announcer.opened("a", true);
    announcer.opened("b", true);
    expect(sent.map(([instanceId]) => instanceId)).toEqual(["a", "b"]);
  });

  it("drops a failure until the machine opens again", async () => {
    const { announcer, sent, fail } = harness();
    announcer.changed(phone);
    announcer.opened("a", true);
    await fail();
    expect(sent).toHaveLength(1);
    announcer.closed("a");
    announcer.opened("a", true);
    expect(sent).toHaveLength(2);
  });

  it("sends a look again that a lost answer may have left replaced", async () => {
    const { announcer, sent, answer, fail } = harness();
    announcer.changed(phone);
    announcer.opened("a", true);
    await answer();
    announcer.changed(cat);
    await fail();
    announcer.changed(phone);
    expect(sent.map(([, icon]) => icon)).toEqual(["iphone", "cat", "iphone"]);
  });

  it("sends nothing for the same look, nor to a machine that stopped", async () => {
    const { announcer, sent, answer } = harness();
    announcer.changed(phone);
    announcer.opened("a", true);
    announcer.changed({ ...phone });
    await answer();
    announcer.changed(cat);
    announcer.closed("a");
    announcer.changed(dog);
    await answer();
    expect(sent).toEqual([
      ["a", "iphone"],
      ["a", "cat"],
    ]);
  });
});
