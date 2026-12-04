import { useQuery } from "@tanstack/react-query";
import { systemService } from "@/services/systemService";
import { mergeWebsiteContent } from "@/shared/config/websiteContent";

export const useSystemSettings = (options?: any) => {
  return useQuery({
    queryKey: ["system-settings"],
    queryFn: () => systemService.getPublicSettings().then((res) => res.data.data),
    staleTime: 1000 * 60 * 5,
    ...options,
  });
};

export const useWebsiteContent = () => {
  const { data } = useSystemSettings();
  return mergeWebsiteContent(data?.websiteContent);
};
