import { axiosClient } from "@/shared/api/axiosClient";
import { WebsiteContentConfig } from "@/shared/config/websiteContent";

export type SystemSettings = {
  earnRate: number;
  redeemRate: number;
  websiteContent?: Partial<WebsiteContentConfig> | null;
};

export const systemService = {
  getPublicSettings: () =>
    axiosClient.get<{ message: string; data: SystemSettings }>("/system/settings/public"),
};
