import Constants from "expo-constants";

const appVariant = Constants.expoConfig?.extra?.appVariant;

export const NOLI_CODE_BRAND_MARK_SOURCE =
  appVariant === "development"
    ? require("../../../../assets/dev/blueprint-web-apple-touch-180.png")
    : appVariant === "preview" || appVariant === "nightly" || appVariant === "canary"
      ? require("../../../../assets/nightly/nightly-web-apple-touch-180.png")
      : require("../../../../assets/prod/noli-black-web-apple-touch-180.png");
