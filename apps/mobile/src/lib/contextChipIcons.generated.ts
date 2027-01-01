import type { ImageSourcePropType } from "react-native";

// Icons: 86efb368f232a81f968189926ad1f0003610d875b2381ce3e9f283d6cb64e185
export const CONTEXT_CHIP_ICON_SOURCES = {
  bot: require("../../assets/context-chip-icons/bot.png"),
  "circle-check": require("../../assets/context-chip-icons/circle-check.png"),
  "circle-dashed": require("../../assets/context-chip-icons/circle-dashed.png"),
  "circle-dot": require("../../assets/context-chip-icons/circle-dot.png"),
  "circle-slash": require("../../assets/context-chip-icons/circle-slash.png"),
  film: require("../../assets/context-chip-icons/film.png"),
  "git-merge": require("../../assets/context-chip-icons/git-merge.png"),
  "git-pull-request-arrow": require("../../assets/context-chip-icons/git-pull-request-arrow.png"),
  "git-pull-request-closed": require("../../assets/context-chip-icons/git-pull-request-closed.png"),
  "git-pull-request-draft": require("../../assets/context-chip-icons/git-pull-request-draft.png"),
  image: require("../../assets/context-chip-icons/image.png"),
  "message-circle": require("../../assets/context-chip-icons/message-circle.png"),
  "messages-square": require("../../assets/context-chip-icons/messages-square.png"),
  "mouse-pointer-click": require("../../assets/context-chip-icons/mouse-pointer-click.png"),
  server: require("../../assets/context-chip-icons/server.png"),
  skill: require("../../assets/context-chip-icons/skill.png"),
  terminal: require("../../assets/context-chip-icons/terminal.png"),
} as const satisfies Readonly<Record<string, ImageSourcePropType>>;

export interface LogoChipIcon {
  readonly source: ImageSourcePropType;
  readonly tintsIcon: boolean;
  readonly accent?: string;
  /** Replaces the image and accent on a light surface. */
  readonly light?: { readonly source: ImageSourcePropType; readonly accent?: string };
}

export const PROVIDER_CHIP_ICONS: Readonly<Record<string, LogoChipIcon>> = {
  claudeAgent: {
    source: require("../../assets/context-chip-icons/provider-claudeAgent.png"),
    accent: "#d97757",
    tintsIcon: false,
  },
  codex: {
    source: require("../../assets/context-chip-icons/provider-codex.png"),
    tintsIcon: true,
  },
  grok: {
    source: require("../../assets/context-chip-icons/provider-grok.png"),
    tintsIcon: true,
  },
  opencode: {
    source: require("../../assets/context-chip-icons/provider-opencode.png"),
    tintsIcon: true,
  },
  antigravity: {
    source: require("../../assets/antigravity.png"),
    accent: "#5b87bf",
    tintsIcon: false,
  },
};

/** Keyed by `ModelMaker`. */
export const MODEL_MAKER_CHIP_ICONS: Readonly<Record<string, LogoChipIcon>> = {
  abacus: {
    source: require("../../assets/context-chip-icons/maker-abacus.png"),
    tintsIcon: false,
    light: { source: require("../../assets/context-chip-icons/maker-abacus-light.png") },
  },
  agentica: {
    source: require("../../assets/context-chip-icons/maker-agentica.png"),
    tintsIcon: true,
  },
  agnes: {
    source: require("../../assets/context-chip-icons/maker-agnes.png"),
    tintsIcon: true,
  },
  ai2: {
    source: require("../../assets/context-chip-icons/maker-ai2.png"),
    accent: "#f0529c",
    tintsIcon: false,
  },
  ai21: {
    source: require("../../assets/context-chip-icons/maker-ai21.png"),
    tintsIcon: true,
  },
  aionLabs: {
    source: require("../../assets/context-chip-icons/maker-aionLabs.png"),
    tintsIcon: true,
  },
  alephAlpha: {
    source: require("../../assets/context-chip-icons/maker-alephAlpha.png"),
    tintsIcon: true,
  },
  amazon: {
    source: require("../../assets/context-chip-icons/maker-amazon.png"),
    tintsIcon: false,
    light: { source: require("../../assets/context-chip-icons/maker-amazon-light.png") },
  },
  apodex: {
    source: require("../../assets/context-chip-icons/maker-apodex.png"),
    tintsIcon: true,
  },
  apple: {
    source: require("../../assets/context-chip-icons/maker-apple.png"),
    tintsIcon: true,
  },
  arcee: {
    source: require("../../assets/context-chip-icons/maker-arcee.png"),
    accent: "#00a8a8",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-arcee-light.png"),
      accent: "#008c8c",
    },
  },
  athMaas: {
    source: require("../../assets/context-chip-icons/maker-athMaas.png"),
    tintsIcon: false,
    light: { source: require("../../assets/context-chip-icons/maker-athMaas-light.png") },
  },
  baai: {
    source: require("../../assets/context-chip-icons/maker-baai.png"),
    accent: "#8b9bf5",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-baai-light.png"),
      accent: "#5b6ee1",
    },
  },
  baichuan: {
    source: require("../../assets/context-chip-icons/maker-baichuan.png"),
    accent: "#ff6933",
    tintsIcon: false,
  },
  baidu: {
    source: require("../../assets/context-chip-icons/maker-baidu.png"),
    accent: "#6f76f2",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-baidu-light.png"),
      accent: "#2932e1",
    },
  },
  bigcode: {
    source: require("../../assets/context-chip-icons/maker-bigcode.png"),
    accent: "#ff6fae",
    tintsIcon: false,
  },
  bigScience: {
    source: require("../../assets/context-chip-icons/maker-bigScience.png"),
    accent: "#ffd3dc",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-bigScience-light.png"),
      accent: "#f2a7b8",
    },
  },
  bilgem: {
    source: require("../../assets/context-chip-icons/maker-bilgem.png"),
    tintsIcon: false,
    light: { source: require("../../assets/context-chip-icons/maker-bilgem-light.png") },
  },
  blackForestLabs: {
    source: require("../../assets/context-chip-icons/maker-blackForestLabs.png"),
    tintsIcon: true,
  },
  bytedance: {
    source: require("../../assets/context-chip-icons/maker-bytedance.png"),
    accent: "#3c8cff",
    tintsIcon: false,
  },
  cactus: {
    source: require("../../assets/context-chip-icons/maker-cactus.png"),
    tintsIcon: true,
  },
  caveman: {
    source: require("../../assets/context-chip-icons/maker-caveman.png"),
    tintsIcon: true,
  },
  cisco: {
    source: require("../../assets/context-chip-icons/maker-cisco.png"),
    accent: "#1ba0d7",
    tintsIcon: false,
  },
  cloudflare: {
    source: require("../../assets/context-chip-icons/maker-cloudflare.png"),
    accent: "#f38020",
    tintsIcon: false,
  },
  cohere: {
    source: require("../../assets/context-chip-icons/maker-cohere.png"),
    accent: "#7fa695",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-cohere-light.png"),
      accent: "#39594d",
    },
  },
  databricks: {
    source: require("../../assets/context-chip-icons/maker-databricks.png"),
    accent: "#ff3621",
    tintsIcon: false,
  },
  datalab: {
    source: require("../../assets/context-chip-icons/maker-datalab.png"),
    tintsIcon: true,
  },
  deepCogito: {
    source: require("../../assets/context-chip-icons/maker-deepCogito.png"),
    accent: "#4e81ee",
    tintsIcon: false,
  },
  deepseek: {
    source: require("../../assets/context-chip-icons/maker-deepseek.png"),
    accent: "#5786fe",
    tintsIcon: false,
  },
  defog: {
    source: require("../../assets/context-chip-icons/maker-defog.png"),
    accent: "#6f86ff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-defog-light.png"),
      accent: "#3f5bf0",
    },
  },
  dendrite: {
    source: require("../../assets/context-chip-icons/maker-dendrite.png"),
    accent: "#dfe8fb",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-dendrite-light.png"),
      accent: "#1f3f7a",
    },
  },
  dotsStudio: {
    source: require("../../assets/context-chip-icons/maker-dotsStudio.png"),
    tintsIcon: true,
  },
  eleutherAi: {
    source: require("../../assets/context-chip-icons/maker-eleutherAi.png"),
    tintsIcon: true,
  },
  elorian: {
    source: require("../../assets/context-chip-icons/maker-elorian.png"),
    accent: "#eeeae2",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-elorian-light.png"),
      accent: "#a39a85",
    },
  },
  empero: {
    source: require("../../assets/context-chip-icons/maker-empero.png"),
    tintsIcon: true,
  },
  essentialAi: {
    source: require("../../assets/context-chip-icons/maker-essentialAi.png"),
    accent: "#a58bdb",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-essentialAi-light.png"),
      accent: "#6a46ac",
    },
  },
  fastino: {
    source: require("../../assets/context-chip-icons/maker-fastino.png"),
    tintsIcon: true,
  },
  fireworks: {
    source: require("../../assets/context-chip-icons/maker-fireworks.png"),
    accent: "#9a6bff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-fireworks-light.png"),
      accent: "#5019c5",
    },
  },
  google: {
    source: require("../../assets/context-chip-icons/maker-google.png"),
    accent: "#4285f4",
    tintsIcon: false,
  },
  hCompany: {
    source: require("../../assets/context-chip-icons/maker-hCompany.png"),
    tintsIcon: true,
  },
  huawei: {
    source: require("../../assets/context-chip-icons/maker-huawei.png"),
    accent: "#ff4557",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-huawei-light.png"),
      accent: "#e0001b",
    },
  },
  huggingFace: {
    source: require("../../assets/context-chip-icons/maker-huggingFace.png"),
    accent: "#ffd21e",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-huggingFace-light.png"),
      accent: "#ff9d00",
    },
  },
  humain: {
    source: require("../../assets/context-chip-icons/maker-humain.png"),
    tintsIcon: true,
  },
  ibm: {
    source: require("../../assets/context-chip-icons/maker-ibm.png"),
    accent: "#78a9ff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-ibm-light.png"),
      accent: "#0f62fe",
    },
  },
  inclusionAi: {
    source: require("../../assets/context-chip-icons/maker-inclusionAi.png"),
    accent: "#6685ff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-inclusionAi-light.png"),
      accent: "#144dff",
    },
  },
  inferenceNet: {
    source: require("../../assets/context-chip-icons/maker-inferenceNet.png"),
    tintsIcon: true,
  },
  intel: {
    source: require("../../assets/context-chip-icons/maker-intel.png"),
    accent: "#3d9be0",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-intel-light.png"),
      accent: "#0071c5",
    },
  },
  internLm: {
    source: require("../../assets/context-chip-icons/maker-internLm.png"),
    accent: "#b4b4c6",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-internLm-light.png"),
      accent: "#858599",
    },
  },
  jetBrains: {
    source: require("../../assets/context-chip-icons/maker-jetBrains.png"),
    tintsIcon: true,
  },
  jina: {
    source: require("../../assets/context-chip-icons/maker-jina.png"),
    tintsIcon: true,
  },
  kt: {
    source: require("../../assets/context-chip-icons/maker-kt.png"),
    accent: "#ff5050",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-kt-light.png"),
      accent: "#ff2f2f",
    },
  },
  kwaipilot: {
    source: require("../../assets/context-chip-icons/maker-kwaipilot.png"),
    tintsIcon: true,
  },
  lg: {
    source: require("../../assets/context-chip-icons/maker-lg.png"),
    accent: "#d9466f",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-lg-light.png"),
      accent: "#a50034",
    },
  },
  lightOn: {
    source: require("../../assets/context-chip-icons/maker-lightOn.png"),
    accent: "#4db6cc",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-lightOn-light.png"),
      accent: "#3a9fb5",
    },
  },
  liquid: {
    source: require("../../assets/context-chip-icons/maker-liquid.png"),
    tintsIcon: true,
  },
  llamaIndex: {
    source: require("../../assets/context-chip-icons/maker-llamaIndex.png"),
    tintsIcon: true,
  },
  llava: {
    source: require("../../assets/context-chip-icons/maker-llava.png"),
    accent: "#ff7a5c",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-llava-light.png"),
      accent: "#e0533a",
    },
  },
  llmJp: {
    source: require("../../assets/context-chip-icons/maker-llmJp.png"),
    accent: "#ec82a6",
    tintsIcon: false,
  },
  lmsys: {
    source: require("../../assets/context-chip-icons/maker-lmsys.png"),
    tintsIcon: true,
  },
  longcat: {
    source: require("../../assets/context-chip-icons/maker-longcat.png"),
    accent: "#29e154",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-longcat-light.png"),
      accent: "#1fb845",
    },
  },
  maincode: {
    source: require("../../assets/context-chip-icons/maker-maincode.png"),
    accent: "#00d9a3",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-maincode-light.png"),
      accent: "#00b98a",
    },
  },
  menlo: {
    source: require("../../assets/context-chip-icons/maker-menlo.png"),
    tintsIcon: true,
  },
  meta: {
    source: require("../../assets/context-chip-icons/maker-meta.png"),
    accent: "#3b8cf2",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-meta-light.png"),
      accent: "#0467df",
    },
  },
  microsoft: {
    source: require("../../assets/context-chip-icons/maker-microsoft.png"),
    accent: "#f25022",
    tintsIcon: false,
  },
  migtissera: {
    source: require("../../assets/context-chip-icons/maker-migtissera.png"),
    accent: "#ff4a50",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-migtissera-light.png"),
      accent: "#d8232a",
    },
  },
  minimax: {
    source: require("../../assets/context-chip-icons/maker-minimax.png"),
    accent: "#e73562",
    tintsIcon: false,
  },
  mistral: {
    source: require("../../assets/context-chip-icons/maker-mistral.png"),
    accent: "#fa520f",
    tintsIcon: false,
  },
  mixedbread: {
    source: require("../../assets/context-chip-icons/maker-mixedbread.png"),
    accent: "#f0582c",
    tintsIcon: false,
  },
  moondream: {
    source: require("../../assets/context-chip-icons/maker-moondream.png"),
    tintsIcon: true,
  },
  moonshot: {
    source: require("../../assets/context-chip-icons/maker-moonshot.png"),
    tintsIcon: true,
  },
  morph: {
    source: require("../../assets/context-chip-icons/maker-morph.png"),
    tintsIcon: true,
  },
  motif: {
    source: require("../../assets/context-chip-icons/maker-motif.png"),
    tintsIcon: true,
  },
  multiverse: {
    source: require("../../assets/context-chip-icons/maker-multiverse.png"),
    accent: "#ff0a45",
    tintsIcon: false,
  },
  nanbeige: {
    source: require("../../assets/context-chip-icons/maker-nanbeige.png"),
    accent: "#c6f2de",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-nanbeige-light.png"),
      accent: "#1f7a68",
    },
  },
  nanonets: {
    source: require("../../assets/context-chip-icons/maker-nanonets.png"),
    accent: "#7d92ff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-nanonets-light.png"),
      accent: "#546fff",
    },
  },
  naver: {
    source: require("../../assets/context-chip-icons/maker-naver.png"),
    accent: "#03c75a",
    tintsIcon: false,
  },
  nexa: {
    source: require("../../assets/context-chip-icons/maker-nexa.png"),
    tintsIcon: true,
  },
  nexAgi: {
    source: require("../../assets/context-chip-icons/maker-nexAgi.png"),
    tintsIcon: true,
  },
  nexusflow: {
    source: require("../../assets/context-chip-icons/maker-nexusflow.png"),
    accent: "#2f7fe6",
    tintsIcon: false,
  },
  nomic: {
    source: require("../../assets/context-chip-icons/maker-nomic.png"),
    tintsIcon: true,
  },
  nous: {
    source: require("../../assets/context-chip-icons/maker-nous.png"),
    tintsIcon: true,
  },
  nvidia: {
    source: require("../../assets/context-chip-icons/maker-nvidia.png"),
    accent: "#76b900",
    tintsIcon: false,
  },
  occ: {
    source: require("../../assets/context-chip-icons/maker-occ.png"),
    accent: "#40efd0",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-occ-light.png"),
      accent: "#12a894",
    },
  },
  openai: {
    source: require("../../assets/context-chip-icons/maker-openai.png"),
    tintsIcon: true,
  },
  openBmb: {
    source: require("../../assets/context-chip-icons/maker-openBmb.png"),
    accent: "#5b80ff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-openBmb-light.png"),
      accent: "#2e5bff",
    },
  },
  openChat: {
    source: require("../../assets/context-chip-icons/maker-openChat.png"),
    accent: "#6595f1",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-openChat-light.png"),
      accent: "#336bd7",
    },
  },
  openDataLab: {
    source: require("../../assets/context-chip-icons/maker-openDataLab.png"),
    accent: "#4a9ada",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-openDataLab-light.png"),
      accent: "#1f73b7",
    },
  },
  openHands: {
    source: require("../../assets/context-chip-icons/maker-openHands.png"),
    tintsIcon: true,
  },
  orcaRouter: {
    source: require("../../assets/context-chip-icons/maker-orcaRouter.png"),
    accent: "#5a9dff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-orcaRouter-light.png"),
      accent: "#1b6fe8",
    },
  },
  osaurus: {
    source: require("../../assets/context-chip-icons/maker-osaurus.png"),
    accent: "#7c9df0",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-osaurus-light.png"),
      accent: "#1f4bb5",
    },
  },
  peculiarRagdoll: {
    source: require("../../assets/context-chip-icons/maker-peculiarRagdoll.png"),
    accent: "#22d022",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-peculiarRagdoll-light.png"),
      accent: "#12a512",
    },
  },
  perceptron: {
    source: require("../../assets/context-chip-icons/maker-perceptron.png"),
    tintsIcon: true,
  },
  perplexity: {
    source: require("../../assets/context-chip-icons/maker-perplexity.png"),
    accent: "#1fb8cd",
    tintsIcon: false,
  },
  phind: {
    source: require("../../assets/context-chip-icons/maker-phind.png"),
    accent: "#b48cf0",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-phind-light.png"),
      accent: "#8a5bd0",
    },
  },
  poolside: {
    source: require("../../assets/context-chip-icons/maker-poolside.png"),
    accent: "#8a83ff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-poolside-light.png"),
      accent: "#4137ff",
    },
  },
  preferredNetworks: {
    source: require("../../assets/context-chip-icons/maker-preferredNetworks.png"),
    accent: "#5b8fe0",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-preferredNetworks-light.png"),
      accent: "#1a4fa0",
    },
  },
  primeIntellect: {
    source: require("../../assets/context-chip-icons/maker-primeIntellect.png"),
    tintsIcon: true,
  },
  prismMl: {
    source: require("../../assets/context-chip-icons/maker-prismMl.png"),
    accent: "#d5dae2",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-prismMl-light.png"),
      accent: "#2b333f",
    },
  },
  pygmalion: {
    source: require("../../assets/context-chip-icons/maker-pygmalion.png"),
    accent: "#2f86ff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-pygmalion-light.png"),
      accent: "#2f86ff",
    },
  },
  qihoo360: {
    source: require("../../assets/context-chip-icons/maker-qihoo360.png"),
    accent: "#34c763",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-qihoo360-light.png"),
      accent: "#1fa84a",
    },
  },
  qwen: {
    source: require("../../assets/context-chip-icons/maker-qwen.png"),
    accent: "#8674f5",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-qwen-light.png"),
      accent: "#6950ef",
    },
  },
  radixArk: {
    source: require("../../assets/context-chip-icons/maker-radixArk.png"),
    accent: "#d55816",
    tintsIcon: false,
  },
  rakuten: {
    source: require("../../assets/context-chip-icons/maker-rakuten.png"),
    accent: "#ff3b3b",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-rakuten-light.png"),
      accent: "#bf0000",
    },
  },
  reflection: {
    source: require("../../assets/context-chip-icons/maker-reflection.png"),
    tintsIcon: true,
  },
  reka: {
    source: require("../../assets/context-chip-icons/maker-reka.png"),
    tintsIcon: true,
  },
  relace: {
    source: require("../../assets/context-chip-icons/maker-relace.png"),
    tintsIcon: true,
  },
  replit: {
    source: require("../../assets/context-chip-icons/maker-replit.png"),
    accent: "#f26207",
    tintsIcon: false,
  },
  riverAi: {
    source: require("../../assets/context-chip-icons/maker-riverAi.png"),
    accent: "#c3d4f5",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-riverAi-light.png"),
      accent: "#14205a",
    },
  },
  rwkv: {
    source: require("../../assets/context-chip-icons/maker-rwkv.png"),
    accent: "#8a7af8",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-rwkv-light.png"),
      accent: "#3431c3",
    },
  },
  sakana: {
    source: require("../../assets/context-chip-icons/maker-sakana.png"),
    accent: "#ff5a5f",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-sakana-light.png"),
      accent: "#d7262b",
    },
  },
  salesforce: {
    source: require("../../assets/context-chip-icons/maker-salesforce.png"),
    accent: "#00a1e0",
    tintsIcon: false,
  },
  sambaNova: {
    source: require("../../assets/context-chip-icons/maker-sambaNova.png"),
    accent: "#ee7624",
    tintsIcon: false,
  },
  sarvam: {
    source: require("../../assets/context-chip-icons/maker-sarvam.png"),
    tintsIcon: true,
  },
  seaAiLab: {
    source: require("../../assets/context-chip-icons/maker-seaAiLab.png"),
    accent: "#ea2128",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-seaAiLab-light.png"),
      accent: "#ea2128",
    },
  },
  senseNova: {
    source: require("../../assets/context-chip-icons/maker-senseNova.png"),
    accent: "#9a7bff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-senseNova-light.png"),
      accent: "#5b2aef",
    },
  },
  serviceNow: {
    source: require("../../assets/context-chip-icons/maker-serviceNow.png"),
    accent: "#62d84e",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-serviceNow-light.png"),
      accent: "#4bb543",
    },
  },
  skTelecom: {
    source: require("../../assets/context-chip-icons/maker-skTelecom.png"),
    tintsIcon: false,
    light: { source: require("../../assets/context-chip-icons/maker-skTelecom-light.png") },
  },
  skywork: {
    source: require("../../assets/context-chip-icons/maker-skywork.png"),
    accent: "#4d5eff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-skywork-light.png"),
      accent: "#4d5eff",
    },
  },
  snowflake: {
    source: require("../../assets/context-chip-icons/maker-snowflake.png"),
    accent: "#29b5e8",
    tintsIcon: false,
  },
  sparkLlm: {
    source: require("../../assets/context-chip-icons/maker-sparkLlm.png"),
    accent: "#8f83ff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-sparkLlm-light.png"),
      accent: "#6a5bff",
    },
  },
  speakLeash: {
    source: require("../../assets/context-chip-icons/maker-speakLeash.png"),
    accent: "#ff6a4d",
    tintsIcon: false,
  },
  stability: {
    source: require("../../assets/context-chip-icons/maker-stability.png"),
    accent: "#9d39ff",
    tintsIcon: false,
  },
  stepfun: {
    source: require("../../assets/context-chip-icons/maker-stepfun.png"),
    accent: "#01a9ff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-stepfun-light.png"),
      accent: "#0160ff",
    },
  },
  swissAi: {
    source: require("../../assets/context-chip-icons/maker-swissAi.png"),
    accent: "#ff4d5e",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-swissAi-light.png"),
      accent: "#e2001a",
    },
  },
  tencent: {
    source: require("../../assets/context-chip-icons/maker-tencent.png"),
    accent: "#4d88f0",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-tencent-light.png"),
      accent: "#0052d9",
    },
  },
  tesslate: {
    source: require("../../assets/context-chip-icons/maker-tesslate.png"),
    accent: "#f2592a",
    tintsIcon: false,
  },
  thinkingMachines: {
    source: require("../../assets/context-chip-icons/maker-thinkingMachines.png"),
    tintsIcon: false,
    light: { source: require("../../assets/context-chip-icons/maker-thinkingMachines-light.png") },
  },
  thomsonReuters: {
    source: require("../../assets/context-chip-icons/maker-thomsonReuters.png"),
    accent: "#ff8000",
    tintsIcon: false,
  },
  tii: {
    source: require("../../assets/context-chip-icons/maker-tii.png"),
    accent: "#9a5cff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-tii-light.png"),
      accent: "#6400ff",
    },
  },
  together: {
    source: require("../../assets/context-chip-icons/maker-together.png"),
    accent: "#5b9bff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-together-light.png"),
      accent: "#0f6fff",
    },
  },
  trillion: {
    source: require("../../assets/context-chip-icons/maker-trillion.png"),
    tintsIcon: true,
  },
  upstage: {
    source: require("../../assets/context-chip-icons/maker-upstage.png"),
    accent: "#a08bfc",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-upstage-light.png"),
      accent: "#805dfa",
    },
  },
  utterProject: {
    source: require("../../assets/context-chip-icons/maker-utterProject.png"),
    accent: "#f4702e",
    tintsIcon: false,
  },
  venice: {
    source: require("../../assets/context-chip-icons/maker-venice.png"),
    accent: "#ff6b3d",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-venice-light.png"),
      accent: "#dd3300",
    },
  },
  weibo: {
    source: require("../../assets/context-chip-icons/maker-weibo.png"),
    accent: "#ff6a45",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-weibo-light.png"),
      accent: "#e8441f",
    },
  },
  xai: {
    source: require("../../assets/context-chip-icons/maker-xai.png"),
    tintsIcon: true,
  },
  xiaomi: {
    source: require("../../assets/context-chip-icons/maker-xiaomi.png"),
    accent: "#ff6900",
    tintsIcon: false,
  },
  xingChen: {
    source: require("../../assets/context-chip-icons/maker-xingChen.png"),
    accent: "#4d8cff",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-xingChen-light.png"),
      accent: "#1763e8",
    },
  },
  yandex: {
    source: require("../../assets/context-chip-icons/maker-yandex.png"),
    accent: "#fc3f1d",
    tintsIcon: false,
  },
  yi: {
    source: require("../../assets/context-chip-icons/maker-yi.png"),
    accent: "#00e022",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-yi-light.png"),
      accent: "#003425",
    },
  },
  yuyao: {
    source: require("../../assets/context-chip-icons/maker-yuyao.png"),
    accent: "#5f8bf0",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-yuyao-light.png"),
      accent: "#1c47b0",
    },
  },
  zai: {
    source: require("../../assets/context-chip-icons/maker-zai.png"),
    tintsIcon: true,
  },
};

/** Keyed by `ClosedBrand`, for its models where the provider runs any maker's models. */
export const CLOSED_BRAND_CHIP_ICONS: Readonly<Record<string, LogoChipIcon>> = {
  claude: {
    source: require("../../assets/context-chip-icons/brand-claude.png"),
    accent: "#d97757",
    tintsIcon: false,
  },
  composer: {
    source: require("../../assets/context-chip-icons/brand-composer.png"),
    tintsIcon: true,
  },
  gemini: {
    source: require("../../assets/context-chip-icons/maker-google.png"),
    accent: "#4285f4",
    tintsIcon: false,
  },
  gpt: {
    source: require("../../assets/context-chip-icons/maker-openai.png"),
    tintsIcon: true,
  },
  grok: {
    source: require("../../assets/context-chip-icons/maker-xai.png"),
    tintsIcon: true,
  },
  muse: {
    source: require("../../assets/context-chip-icons/maker-meta.png"),
    accent: "#3b8cf2",
    tintsIcon: false,
    light: {
      source: require("../../assets/context-chip-icons/maker-meta-light.png"),
      accent: "#0467df",
    },
  },
};

/** For a model whose maker has no mark, where its provider runs any maker's models. */
export const GENERIC_MODEL_CHIP_ICON: LogoChipIcon = {
  source: require("../../assets/context-chip-icons/model-generic.png"),
  tintsIcon: false,
  light: { source: require("../../assets/context-chip-icons/model-generic-light.png") },
};
