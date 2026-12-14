export type GroundTruthCategory =
  | "otp"
  | "expired_coupon_or_event"
  | "duplicate"
  | "chat"
  | "photo_or_face"
  | "financial_medical_legal"
  | "reference_or_unique";

export interface EvalItem {
  id: string;
  split: "tune" | "test";
  imagePath: string;
  theme: "light" | "dark";
  groundTruthTier: "safe_to_delete" | "must_keep";
  groundTruthCategory: GroundTruthCategory;
  expectedSignals: {
    dates: string[];
    codes: string[];
  };
  cachedInput: {
    sha256: string;
    dhash: string | null;
    width: number;
    height: number;
    capturedAt: number;
    relativePath: string;
    originalFilename: string;
    ocrText: string;
    ocrMeanConf: number;
    ocrMinCodeConf: number;
  };
}

export interface EvalDataset {
  referenceNowIso: string;
  items: EvalItem[];
}
