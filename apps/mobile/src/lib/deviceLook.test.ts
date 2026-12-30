import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { describe, expect, it } from "vite-plus/test";

import { makeLookAnnouncer } from "../connection/mesh/look-announcer";
import {
  AUTOMATIC_DEVICE_LOOK,
  detectDeviceLook,
  type DeviceLookOverride,
  makeDeviceLookAtom,
  resolveDeviceLook,
} from "./deviceLook";

const phone = detectDeviceLook({ os: "android", tablet: false });

describe("detectDeviceLook", () => {
  it.each([
    ["ios", false, "iphone", "apple"],
    ["ios", true, "ipad", "apple"],
    ["android", false, "android-phone", "android"],
    ["android", true, "android-tablet", "android"],
  ])("reads %s, tablet %s, as %s with %s", (os, tablet, icon, badge) => {
    expect(detectDeviceLook({ os, tablet })).toEqual({ icon, badge });
  });
});

describe("resolveDeviceLook", () => {
  it("follows what was detected until the user chooses, and again after the undo", () => {
    expect(resolveDeviceLook(phone)).toEqual(phone);
    expect(resolveDeviceLook(phone, { icon: "cat", badge: "none" })).toEqual({
      icon: "cat",
      badge: null,
    });
    expect(resolveDeviceLook(phone, AUTOMATIC_DEVICE_LOOK)).toEqual(phone);
  });

  it("overrides the icon and the badge apart", () => {
    expect(resolveDeviceLook(phone, { icon: "cat", badge: null })).toEqual({
      icon: "cat",
      badge: "android",
    });
    expect(resolveDeviceLook(phone, { icon: null, badge: "ubuntu" })).toEqual({
      icon: "android-phone",
      badge: "ubuntu",
    });
  });

  it("falls back to what was detected for ids this build does not know", () => {
    const newer = "from-a-newer-build";
    expect(resolveDeviceLook(phone, { icon: newer, badge: newer })).toEqual(phone);
  });
});

describe("the first start after an update", () => {
  type Stored = { readonly firstRunCompleted?: boolean; readonly deviceLook?: DeviceLookOverride };
  const preferences = Atom.make<AsyncResult.AsyncResult<Stored>>(AsyncResult.initial());
  const look = makeDeviceLookAtom(phone, preferences);

  it("is Automatic, as no released version stored a choice, and is announced once read", () => {
    const registry = AtomRegistry.make();
    const sent: string[] = [];
    const announcer = makeLookAnnouncer(async (instanceId, { icon, badge }) => {
      sent.push(`${instanceId} ${icon} ${badge}`);
    });
    registry.subscribe(look, (current) => current !== null && announcer.changed(current), {
      immediate: true,
    });
    announcer.opened("a", true);
    announcer.opened("b", false);
    expect(registry.get(look)).toBeNull();
    expect(sent).toEqual([]);
    registry.set(preferences, AsyncResult.success({ firstRunCompleted: true }));
    expect(registry.get(look)).toEqual(phone);
    expect(sent).toEqual(["a android-phone android"]);
  });

  it("keeps a choice made after it", () => {
    const registry = AtomRegistry.make();
    const deviceLook = { icon: "cat", badge: "none" };
    registry.set(preferences, AsyncResult.success({ deviceLook }));
    expect(registry.get(look)).toEqual({ icon: "cat", badge: null });
  });
});
