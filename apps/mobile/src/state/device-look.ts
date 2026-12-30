import { DeviceType, deviceType } from "expo-device";
import { Platform } from "react-native";

import { detectDeviceLook, makeDeviceLookAtom } from "../lib/deviceLook";
import { mobilePreferencesAtom } from "./preferences";

export const detectedDeviceLook = detectDeviceLook({
  os: Platform.OS,
  tablet: deviceType === DeviceType.TABLET,
});

export const deviceLookAtom = makeDeviceLookAtom(detectedDeviceLook, mobilePreferencesAtom);
