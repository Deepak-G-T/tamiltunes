import React from 'react';
import { Mic, MicOff, X, Search as SearchIcon, AlertCircle } from 'lucide-react';
import { VOICE_LANGUAGES } from '../../lib/voiceSearch';

/**
 * Responsive charcoal & red Voice Search panel with live transcript editing,
 * Tamil/English language switcher, animated waveform, and accessible controls.
 */
const VoiceSearchOverlay = ({
  isOpen,
  isSupported,
  isListening,
  lang,
  onSelectLang,
  transcript,
  onTranscriptChange,
  error,
  onStart,
  onStop,
  onCancel,
  onSearch,
}) => {
  if (!isOpen && !isListening && !error) return null;

  const canSearch = Boolean(transcript && transcript.trim().length > 0);

  return (
    <section
      aria-label="Voice search"
      data-testid="voice-search-panel"
      className="max-w-2xl rounded-2xl bg-surface-2 border border-zinc-800/90 shadow-2xl p-4 sm:p-5 space-y-4 animate-in fade-in duration-150"
    >
      {/* Header row: status + language switcher + close */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors ${
              isListening
                ? 'bg-brand-500 text-white shadow-[0_0_20px_rgba(239,68,68,0.45)] animate-pulse'
                : error
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                  : 'bg-surface-3 text-zinc-300'
            }`}
            aria-hidden="true"
          >
            {isSupported ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
          </span>
          <div>
            <p className="text-sm font-semibold text-white">
              {isListening
                ? 'Listening...'
                : error
                  ? 'Voice search paused'
                  : canSearch
                    ? 'Review or edit your search'
                    : 'Ready for voice search'}
            </p>
            <p className="text-xs text-zinc-400">
              {isListening
                ? `Speak a song, movie, or artist (${lang === 'ta-IN' ? 'Tamil' : 'English'})`
                : 'Audio is processed by your browser and never stored'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div
            role="group"
            aria-label="Voice recognition language"
            className="inline-flex items-center rounded-full bg-surface-3 p-0.5 border border-zinc-800"
          >
            {VOICE_LANGUAGES.map((item) => {
              const active = lang === item.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => onSelectLang(item.code)}
                  aria-pressed={active}
                  data-testid={`voice-lang-${item.code}`}
                  className={`min-h-8 px-3 rounded-full text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-brand-500 text-white'
                      : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Close voice search"
            data-testid="voice-close-button"
            className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-full text-zinc-400 hover:text-white hover:bg-surface-3 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Animated waveform while listening */}
      {isListening && (
        <div
          aria-hidden="true"
          data-testid="voice-waveform"
          className="flex items-center justify-center gap-1.5 h-10 rounded-xl bg-surface-3/80 border border-brand-500/25 px-4"
        >
          {[0, 1, 2, 3, 4, 5, 6].map((bar) => (
            <span
              key={bar}
              className="w-1.5 rounded-full bg-brand-500 animate-pulse motion-reduce:animate-none"
              style={{
                height: `${14 + ((bar * 7) % 18)}px`,
                animationDelay: `${bar * 110}ms`,
              }}
            />
          ))}
        </div>
      )}

      {/* Friendly error or unsupported browser notice */}
      {error && (
        <div
          role="alert"
          data-testid="voice-error"
          className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-amber-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Editable transcript field */}
      {isSupported && (
        <div className="space-y-1.5">
          <label htmlFor="voice-transcript-input" className="sr-only">
            Recognized speech
          </label>
          <input
            id="voice-transcript-input"
            type="text"
            value={transcript}
            onChange={(e) => onTranscriptChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canSearch) {
                e.preventDefault();
                onSearch();
              }
            }}
            placeholder={isListening ? 'Listening for your voice...' : 'Recognized text will appear here'}
            aria-label="Recognized speech"
            data-testid="voice-transcript-input"
            className="w-full px-3.5 py-2.5 rounded-xl bg-surface-3 border border-zinc-700/80 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-brand-500 transition-colors"
          />
        </div>
      )}

      {/* Action buttons: Cancel, Listen/Retry, Search */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          data-testid="voice-cancel-button"
          className="min-h-11 px-4 rounded-full bg-surface-3 hover:bg-surface-4 text-zinc-200 text-xs sm:text-sm font-medium transition-colors"
        >
          Cancel
        </button>

        {isSupported && (
          isListening ? (
            <button
              type="button"
              onClick={onStop}
              data-testid="voice-stop-button"
              className="min-h-11 px-4 rounded-full bg-zinc-800 hover:bg-zinc-700 text-white text-xs sm:text-sm font-medium transition-colors"
            >
              Stop listening
            </button>
          ) : (
            <button
              type="button"
              onClick={onStart}
              data-testid="voice-retry-button"
              className="min-h-11 px-4 rounded-full bg-surface-3 hover:bg-surface-4 border border-zinc-700 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <Mic className="w-3.5 h-3.5 text-brand-400" aria-hidden="true" />
              <span>{error ? 'Try again' : 'Speak again'}</span>
            </button>
          )
        )}

        <button
          type="button"
          onClick={onSearch}
          disabled={!canSearch}
          data-testid="voice-search-submit"
          className="min-h-11 px-5 rounded-full bg-brand-500 hover:bg-brand-600 disabled:opacity-40 disabled:pointer-events-none text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
        >
          <SearchIcon className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Search</span>
        </button>
      </div>
    </section>
  );
};

export default VoiceSearchOverlay;
