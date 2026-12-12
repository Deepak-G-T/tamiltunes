import { useState, useRef, useEffect, useCallback } from 'react';
import { isNativeApp } from '../lib/platform';
import { VoiceSearch } from '../lib/voiceSearchPlugin';
import {
  DEFAULT_VOICE_LANG,
  getSpeechRecognitionCtor,
  mapVoiceSearchError,
  normalizeVoiceTranscript,
} from '../lib/voiceSearch';

/**
 * Manages Voice Search across both Web (SpeechRecognition API) and Android APK (VoiceSearchPlugin).
 * Prevents duplicate sessions, supports Tamil (ta-IN) and English (en-IN),
 * streams interim transcripts, and aborts cleanly on cancel or unmount.
 */
export function useVoiceSearch({ initialLang = DEFAULT_VOICE_LANG, onInterim, onResult } = {}) {
  const native = isNativeApp();
  const [nativeSupported, setNativeSupported] = useState(true);
  const isSupported = native ? nativeSupported : Boolean(getSpeechRecognitionCtor());

  const [lang, setLang] = useState(initialLang);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState(null);

  const recognitionRef = useRef(null);
  const nativeHandlesRef = useRef([]);
  const isListeningRef = useRef(false);
  const cancelledRef = useRef(false);
  const hadErrorRef = useRef(false);
  const finalTranscriptRef = useRef('');
  const latestTranscriptRef = useRef('');
  const onInterimRef = useRef(onInterim);
  const onResultRef = useRef(onResult);

  useEffect(() => {
    onInterimRef.current = onInterim;
    onResultRef.current = onResult;
  }, [onInterim, onResult]);

  useEffect(() => {
    if (!native) return;
    let active = true;
    VoiceSearch.isSupported()
      .then((res) => {
        if (active && typeof res?.supported === 'boolean') {
          setNativeSupported(res.supported);
        }
      })
      .catch(() => {
        if (active) setNativeSupported(false);
      });
    return () => {
      active = false;
    };
  }, [native]);

  const removeNativeListeners = useCallback(async () => {
    const handles = nativeHandlesRef.current;
    nativeHandlesRef.current = [];
    for (const h of handles) {
      try {
        await h?.remove?.();
      } catch {
        /* ignore */
      }
    }
  }, []);

  const cleanupInstance = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    isListeningRef.current = false;
    setIsListening(false);
    if (rec) {
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
    }
    if (native) {
      void removeNativeListeners();
    }
  }, [native, removeNativeListeners]);

  const cancelListening = useCallback(() => {
    cancelledRef.current = true;
    const rec = recognitionRef.current;
    cleanupInstance();
    if (native) {
      VoiceSearch.cancel().catch(() => {});
      return;
    }
    if (rec) {
      try {
        rec.abort();
      } catch {
        try {
          rec.stop();
        } catch {
          /* ignore */
        }
      }
    }
  }, [native, cleanupInstance]);

  const stopListening = useCallback(() => {
    if (!isListeningRef.current) return;
    if (native) {
      VoiceSearch.stop().catch(() => cancelListening());
      return;
    }
    const rec = recognitionRef.current;
    if (!rec) return;
    try {
      rec.stop();
    } catch {
      cancelListening();
    }
  }, [native, cancelListening]);

  const clearError = useCallback(() => setError(null), []);

  const startNativeListening = useCallback(
    async (targetLang) => {
      try {
        await removeNativeListeners();
        const h1 = await VoiceSearch.addListener('partialResult', ({ text }) => {
          if (cancelledRef.current) return;
          const clean = normalizeVoiceTranscript(text);
          if (!clean) return;
          latestTranscriptRef.current = clean;
          setTranscript(clean);
          onInterimRef.current?.(clean);
        });
        const h2 = await VoiceSearch.addListener('result', ({ text }) => {
          if (cancelledRef.current) return;
          const clean = normalizeVoiceTranscript(text || latestTranscriptRef.current);
          cleanupInstance();
          if (!clean) {
            setError(mapVoiceSearchError('no-speech'));
            return;
          }
          setTranscript(clean);
          onResultRef.current?.(clean);
        });
        const h3 = await VoiceSearch.addListener('error', ({ code }) => {
          hadErrorRef.current = true;
          const msg = mapVoiceSearchError(code);
          if (msg && !cancelledRef.current) {
            setError(msg);
          }
          cleanupInstance();
        });
        nativeHandlesRef.current = [h1, h2, h3];
        await VoiceSearch.start({ lang: targetLang });
      } catch (err) {
        hadErrorRef.current = true;
        cleanupInstance();
        const code = err?.code || (String(err?.message || '').toLowerCase().includes('permission') ? 'not-allowed' : 'audio-capture');
        setError(mapVoiceSearchError(code));
      }
    },
    [cleanupInstance, removeNativeListeners]
  );

  const startListening = useCallback(
    (overrideLang) => {
      const targetLang = overrideLang || lang;
      if (isListeningRef.current || recognitionRef.current) {
        return false;
      }

      setError(null);
      setTranscript('');
      cancelledRef.current = false;
      hadErrorRef.current = false;
      finalTranscriptRef.current = '';
      latestTranscriptRef.current = '';

      if (native) {
        if (!nativeSupported) {
          setError(mapVoiceSearchError('unsupported'));
          return false;
        }
        isListeningRef.current = true;
        setIsListening(true);
        void startNativeListening(targetLang);
        return true;
      }

      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setError(mapVoiceSearchError('unsupported'));
        return false;
      }

      let rec;
      try {
        rec = new Ctor();
      } catch {
        setError(mapVoiceSearchError('unsupported'));
        return false;
      }

      rec.lang = targetLang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      recognitionRef.current = rec;
      isListeningRef.current = true;
      setIsListening(true);

      rec.onresult = (event) => {
        if (cancelledRef.current) return;
        let interim = '';
        let finalText = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result?.[0]?.transcript || '';
          if (result.isFinal) {
            finalText += `${text} `;
          } else {
            interim += `${text} `;
          }
        }
        const combined = normalizeVoiceTranscript(`${finalText} ${interim}`);
        const normalizedFinal = normalizeVoiceTranscript(finalText);
        if (normalizedFinal) {
          finalTranscriptRef.current = normalizedFinal;
        }
        latestTranscriptRef.current = combined;
        setTranscript(combined);
        if (combined && onInterimRef.current) {
          onInterimRef.current(combined);
        }
      };

      rec.onerror = (event) => {
        hadErrorRef.current = true;
        const msg = mapVoiceSearchError(event?.error);
        if (msg && !cancelledRef.current) {
          setError(msg);
        }
        cleanupInstance();
      };

      rec.onend = () => {
        const wasCancelled = cancelledRef.current;
        const hadError = hadErrorRef.current;
        const finalText = normalizeVoiceTranscript(finalTranscriptRef.current || latestTranscriptRef.current);
        cleanupInstance();
        if (wasCancelled || hadError) return;
        if (!finalText) {
          setError(mapVoiceSearchError('no-speech'));
          return;
        }
        setTranscript(finalText);
        if (onResultRef.current) {
          onResultRef.current(finalText);
        }
      };

      try {
        rec.start();
        return true;
      } catch (err) {
        hadErrorRef.current = true;
        cleanupInstance();
        setError(mapVoiceSearchError(err?.name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture'));
        return false;
      }
    },
    [lang, native, nativeSupported, cleanupInstance, startNativeListening]
  );

  useEffect(() => () => cancelListening(), [cancelListening]);

  return {
    isSupported,
    isListening,
    lang,
    setLang,
    transcript,
    setTranscript,
    error,
    clearError,
    startListening,
    stopListening,
    cancelListening,
  };
}
