import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_CONFIG_PATH = path.resolve(__dirname, "../../../vector-data/recommendation_config.json");

export const DEFAULT_RECOMMENDATION_CONFIG = Object.freeze({
  eventWeights: {
    view_item: 1.0,
    click_item: 1.5,
    wishlist: 2.0,
    add_to_cart: 3.0,
    purchase: 5.0,
  },
  emaGamma: 0.35,
  timeDecayLambda: 0.03,
  blendWeights: {
    cosine: 0.5,
    gnn: 0.35,
    coPurchase: 0.15,
  },
});

const EVENT_KEYS = ["view_item", "click_item", "wishlist", "add_to_cart", "purchase"];

function clampNumber(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Number(n.toFixed(4))));
}

export class RecommendationConfigService {
  constructor(options = {}) {
    this.configFilePath = options.configFilePath ?? DEFAULT_CONFIG_PATH;
    this.persist = options.persist !== false;
    this.config = this.cloneDefaults();
    this.updatedAt = null;

    if (this.persist) {
      this.loadFromDisk();
    }
  }

  cloneDefaults() {
    return {
      eventWeights: { ...DEFAULT_RECOMMENDATION_CONFIG.eventWeights },
      emaGamma: DEFAULT_RECOMMENDATION_CONFIG.emaGamma,
      timeDecayLambda: DEFAULT_RECOMMENDATION_CONFIG.timeDecayLambda,
      blendWeights: { ...DEFAULT_RECOMMENDATION_CONFIG.blendWeights },
    };
  }

  normalizeConfig(input = {}, base = this.config) {
    const nextEventWeights = { ...base.eventWeights };
    if (input.eventWeights && typeof input.eventWeights === "object") {
      for (const key of EVENT_KEYS) {
        if (input.eventWeights[key] !== undefined) {
          nextEventWeights[key] = clampNumber(input.eventWeights[key], 0, 10, base.eventWeights[key]);
        }
      }
    }

    const emaGamma =
      input.emaGamma !== undefined
        ? clampNumber(input.emaGamma, 0.05, 1.0, base.emaGamma)
        : base.emaGamma;

    const timeDecayLambda =
      input.timeDecayLambda !== undefined
        ? clampNumber(input.timeDecayLambda, 0.001, 1.0, base.timeDecayLambda)
        : base.timeDecayLambda;

    let nextBlend = { ...base.blendWeights };
    if (input.blendWeights && typeof input.blendWeights === "object") {
      const c = clampNumber(input.blendWeights.cosine, 0, 1, base.blendWeights.cosine);
      const g = clampNumber(input.blendWeights.gnn, 0, 1, base.blendWeights.gnn);
      const cp = clampNumber(input.blendWeights.coPurchase, 0, 1, base.blendWeights.coPurchase);
      const sum = c + g + cp;
      if (sum > 0) {
        nextBlend = {
          cosine: Number((c / sum).toFixed(4)),
          gnn: Number((g / sum).toFixed(4)),
          coPurchase: Number((cp / sum).toFixed(4)),
        };
      }
    }

    return {
      eventWeights: nextEventWeights,
      emaGamma,
      timeDecayLambda,
      blendWeights: nextBlend,
    };
  }

  loadFromDisk() {
    try {
      if (!fs.existsSync(this.configFilePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.configFilePath, "utf-8"));
      this.config = this.normalizeConfig(raw, this.cloneDefaults());
      this.updatedAt = raw.updatedAt || null;
    } catch (err) {
      console.warn(`⚠️ [REC CONFIG] Không thể nạp recommendation_config.json: ${err.message}`);
    }
  }

  saveToDisk() {
    if (!this.persist) return;
    try {
      const dir = path.dirname(this.configFilePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        this.configFilePath,
        JSON.stringify(
          {
            updatedAt: this.updatedAt,
            ...this.config,
          },
          null,
          2
        ),
        "utf-8"
      );
    } catch (err) {
      console.warn(`⚠️ [REC CONFIG] Không thể lưu recommendation_config.json: ${err.message}`);
    }
  }

  getConfig() {
    return {
      eventWeights: { ...this.config.eventWeights },
      emaGamma: this.config.emaGamma,
      timeDecayLambda: this.config.timeDecayLambda,
      blendWeights: { ...this.config.blendWeights },
      defaults: this.cloneDefaults(),
      updatedAt: this.updatedAt,
    };
  }

  getEventWeight(eventType, fallback = 1.0) {
    if (eventType && Object.prototype.hasOwnProperty.call(this.config.eventWeights, eventType)) {
      return this.config.eventWeights[eventType];
    }
    return fallback;
  }

  updateConfig(partial = {}) {
    this.config = this.normalizeConfig(partial, this.config);
    this.updatedAt = new Date().toISOString();
    this.saveToDisk();
    return this.getConfig();
  }

  resetToDefaults() {
    this.config = this.cloneDefaults();
    this.updatedAt = new Date().toISOString();
    this.saveToDisk();
    return this.getConfig();
  }
}

const recommendationConfig = new RecommendationConfigService();
export default recommendationConfig;
