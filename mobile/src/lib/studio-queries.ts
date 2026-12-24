import { useCallback, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ResponseOf } from "@fitcrm/shared/api/contract";
import type { StudioSet } from "@fitcrm/shared/domain/studio";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/hooks/use-session";
import { absoluteUrl } from "./config";
import { gymKey } from "./query";
import { api } from "./session";

/** GymPilot Studio: the shared exercise library. Locks are decided by the server (plan includes Studio). */

export type StudioCatalog = ResponseOf<"memberStudio">;
export type StudioClip = StudioCatalog["clips"][number];

export function useStudio(enabled = true) {
  const slug = useSession().gym?.slug ?? "none";
  return useQuery({ queryKey: gymKey(slug, "studio"), queryFn: () => api.call("memberStudio"), meta: { sensitive: true }, enabled });
}

/** A 5-minute link to the clip, made absolute for the video player. */
export async function playClip(clipId: string): Promise<string> {
  const { url } = await api.call("memberStudioPlay", { params: { clipId } });
  return absoluteUrl(url) ?? url;
}

const SET_KEY = "studio.set";

/** Men / Women, remembered on this phone. */
export function useStudioSet(): [StudioSet, (s: StudioSet) => void] {
  const [set, setSet] = useState<StudioSet>("MEN");
  useEffect(() => {
    let live = true;
    void AsyncStorage.getItem(SET_KEY).then((v) => {
      if (live && (v === "MEN" || v === "WOMEN")) setSet(v);
    });
    return () => {
      live = false;
    };
  }, []);
  const choose = useCallback((s: StudioSet) => {
    setSet(s);
    void AsyncStorage.setItem(SET_KEY, s);
  }, []);
  return [set, choose];
}
