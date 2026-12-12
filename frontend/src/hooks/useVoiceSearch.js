import { useState, useRef, useEffect, useCallback } from 'react';
import {
  DEFAULT_VOICE_LANG,
  getSpeechRecognitionCtor,
  mapVoiceSearchError,
  normalizeVoiceTranscript,
} from '../lib/voiceSearch';

/**
 * Manages browser Web Speech API recognition state for Voice Search.
 * Prevents duplicate sessions, supports Tamil (ta-IN) and English (en-IN),
 * streams interim transcripts, and aborts cleanly on cancel or unmount.
 */
export function useVoiceSearch({ initialLang = DEFAULT_VOICE_LANG, onInterim, onResult } = {}) {
  const isSupported = Boolean(getSpeechRecognitionCtor());
  const [lang, setLang] = useState(initialLang);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState(null);

  const recognitionRef = useRef(null);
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
  }, []);

  const cancelListening = useCallback(() => {
    cancelledRef.current = true;
    const rec = recognitionRef.current;
    cleanupInstance();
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
  }, [cleanupInstance]);

  const stopListening = useCallback(() => {
    const rec = recognitionRef.current;
    if (!rec || !isListeningRef.current) return;
    try {
      rec.stop();
    } catch {
      cancelListening();
    }
  }, [cancelListening]);

  const clearError = useCallback(() => setError(null), []);

  const startListening = useCallback(
    (overrideLang) => {
      const targetLang = overrideLang || lang;
      if (isListeningRef.current || recognitionRef.current) {
        return false;
      }

      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setError(mapVoiceSearchError('unsupported'));
        return false;
      }

      setError(null);
      setTranscript('');
      cancelledRef.current = false;
      hadErrorRef.current = false;
      finalTranscriptRef.current = '';
      latestTranscriptRef.current = '';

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
        if (normalizedFinal && event.results?.[event.results.length - 1]?.isFinal) {
          // Wait for onend or stop cleanly; keep final transcript ready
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
    [lang, cleanupInstance]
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
