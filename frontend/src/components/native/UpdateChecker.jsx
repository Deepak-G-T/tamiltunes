import { useEffect, useRef } from 'react';
import { useAudio } from '../../context/AudioContext';
import { isNativeApp } from '../../lib/platform';
import { AUTO_CHECK_MS, shouldAutoCheck } from '../../lib/appUpdate';
import { cleanupDownloads, runUpdateCheck } from '../../lib/updater';
import { getUpdateState } from '../../lib/updateState';

/** Android app only (renders nothing). At start it deletes any leftover downloaded APK, then checks for a new version quietly: at most every
 *  12 hours (and periodically while open), never while music plays, and failures are ignored (no toast, no interruption). */
const UpdateChecker = () => {
  const { isPlaying } = useAudio();
  const native = isNativeApp();
  const cleaned = useRef(false);
  const tried = useRef(false);
  const isPlayingRef = useRef(isPlaying);
  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);

  useEffect(() => {
    if (!native) return undefined;
    if (!cleaned.current) { cleaned.current = true; cleanupDownloads(); }
    if (!tried.current && shouldAutoCheck({ native, lastChecked: getUpdateState().lastChecked, isPlaying })) {
      tried.current = true;
      runUpdateCheck().catch(() => {});
    }
    const timer = setInterval(() => {
      if (shouldAutoCheck({ native, lastChecked: getUpdateState().lastChecked, isPlaying: isPlayingRef.current })) {
        runUpdateCheck().catch(() => {});
      }
    }, AUTO_CHECK_MS);
    return () => clearInterval(timer);
  }, [native, isPlaying]);

  return null;
};

export default UpdateChecker;
