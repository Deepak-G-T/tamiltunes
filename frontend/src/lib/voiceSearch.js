/**
 * Pure helpers for browser Web Speech API voice search.
 * Never records, stores, or uploads audio; relies strictly on browser SpeechRecognition.
 */

export const VOICE_LANGUAGES = [
  { code: 'ta-IN', label: 'Tamil', shortLabel: 'TA' },
  { code: 'en-IN', label: 'English', shortLabel: 'EN' },
];

export const DEFAULT_VOICE_LANG = 'ta-IN';

/**
 * Return the browser SpeechRecognition constructor if available, or null.
 */
export function getSpeechRecognitionCtor(win = typeof window !== 'undefined' ? window : undefined) {
  if (!win) return null;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

/**
 * Normalize recognized speech text for the search input.
 */
export function normalizeVoiceTranscript(text) {
  if (typeof text !== 'string') return '';
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Map Web Speech API error codes to friendly, actionable user messages.
 * Returns null for user-initiated aborts so cancelling stays quiet.
 */
export function mapVoiceSearchError(errorCode) {
  switch (errorCode) {
    case 'aborted':
      return null;
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied. Allow mic access in your browser settings or type to search.';
    case 'no-speech':
      return 'No speech was detected. Tap the microphone and try speaking again.';
    case 'audio-capture':
      return 'No microphone was found. Check your audio input device or type to search.';
    case 'network':
      return 'Voice recognition needs an internet connection. Check your network and try again.';
    case 'language-not-supported':
      return 'The selected voice language is not supported in this browser. Try switching between Tamil and English.';
    case 'unsupported':
      return 'Voice search is not supported in this browser. You can still type to search normally.';
    default:
      return 'Voice search could not complete. Please try again or type to search.';
  }
}
