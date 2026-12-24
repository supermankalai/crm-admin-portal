import { useRef, useState, type ReactNode } from "react";
import { Alert } from "react-native";
import { ApiError } from "@fitcrm/shared/api/client";
import { RenewSheet } from "@/components/home/renew-sheet";
import { useHomeSummary } from "@/lib/member-queries";
import { playClip, useStudio, type StudioClip } from "@/lib/studio-queries";
import { ClipPlayer } from "./clip-player";
import { LockedSheet } from "./locked-sheet";

/**
 * Tapping a clip: play it (the server checks and returns a 5-minute link), or, when locked, offer a
 * longer plan through the Renew sheet. A "studio_locked" answer (the plan ended meanwhile) refreshes
 * the catalogue and shows the same offer.
 */
export function useClipActions(gymName: string): { open: (clip: StudioClip) => void; upgrade: () => void; overlays: ReactNode } {
  const studio = useStudio();
  const summary = useHomeSummary();
  const [playing, setPlaying] = useState<{ clip: StudioClip; url: string } | null>(null);
  const [locked, setLocked] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const starting = useRef(false);

  const open = (clip: StudioClip) => {
    if (clip.locked) return setLocked(true);
    if (starting.current) return; // a second tap while the first is starting
    starting.current = true;
    playClip(clip.id)
      .then((url) => setPlaying({ clip, url }))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.code === "studio_locked") {
          void studio.refetch();
          setLocked(true);
          return;
        }
        // Switched off, clip removed by a re-import, or no connection: refresh what's on screen.
        if (e instanceof ApiError) void studio.refetch();
        Alert.alert("That video didn't load", "Check your connection and try again.");
      })
      .finally(() => {
        starting.current = false;
      });
  };
  const upgrade = () => {
    setLocked(false);
    setRenewing(true);
  };

  const overlays = (
    <>
      {playing ? <ClipPlayer clip={playing.clip} url={playing.url} onClose={() => setPlaying(null)} /> : null}
      <LockedSheet open={locked} gymName={gymName} onUpgrade={upgrade} onClose={() => setLocked(false)} />
      <RenewSheet open={renewing} hasPlan={summary.data ? summary.data.state !== "none" : true} onClose={() => setRenewing(false)} />
    </>
  );
  return { open, upgrade, overlays };
}
