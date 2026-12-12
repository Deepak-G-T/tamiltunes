import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import VoiceSearchOverlay from '../components/search/VoiceSearchOverlay';
import {
  VOICE_LANGUAGES,
  DEFAULT_VOICE_LANG,
  getSpeechRecognitionCtor,
  mapVoiceSearchError,
  normalizeVoiceTranscript,
} from '../lib/voiceSearch';

describe('voiceSearch helpers', () => {
  it('supports Tamil (ta-IN) and English (en-IN) with ta-IN as default', () => {
    expect(DEFAULT_VOICE_LANG).toBe('ta-IN');
    expect(VOICE_LANGUAGES.map((l) => l.code)).toEqual(['ta-IN', 'en-IN']);
  });

  it('detects SpeechRecognition or webkitSpeechRecognition constructor', () => {
    expect(getSpeechRecognitionCtor({})).toBeNull();
    const CtorA = function () {};
    const CtorB = function () {};
    expect(getSpeechRecognitionCtor({ SpeechRecognition: CtorA })).toBe(CtorA);
    expect(getSpeechRecognitionCtor({ webkitSpeechRecognition: CtorB })).toBe(CtorB);
  });

  it('normalizes whitespace in recognized transcripts', () => {
    expect(normalizeVoiceTranscript('  Leo   Badass  ')).toBe('Leo Badass');
    expect(normalizeVoiceTranscript(null)).toBe('');
  });

  it('maps speech recognition error codes to friendly messages', () => {
    expect(mapVoiceSearchError('aborted')).toBeNull();
    expect(mapVoiceSearchError('not-allowed')).toMatch(/permission was denied/i);
    expect(mapVoiceSearchError('service-not-allowed')).toMatch(/permission was denied/i);
    expect(mapVoiceSearchError('no-speech')).toMatch(/no speech/i);
    expect(mapVoiceSearchError('network')).toMatch(/internet connection/i);
    expect(mapVoiceSearchError('unsupported')).toMatch(/not supported/i);
  });
});

describe('VoiceSearchOverlay markup', () => {
  const baseProps = {
    isOpen: true,
    isSupported: true,
    isListening: false,
    lang: 'ta-IN',
    onSelectLang: vi.fn(),
    transcript: '',
    onTranscriptChange: vi.fn(),
    error: null,
    onStart: vi.fn(),
    onStop: vi.fn(),
    onCancel: vi.fn(),
    onSearch: vi.fn(),
  };

  it('renders nothing when closed, idle, and without errors', () => {
    expect(renderToStaticMarkup(<VoiceSearchOverlay {...baseProps} isOpen={false} />)).toBe('');
  });

  it('renders animated waveform, Tamil/English toggles, and Cancel/Search actions while listening', () => {
    const html = renderToStaticMarkup(
      <VoiceSearchOverlay {...baseProps} isListening={true} transcript="Anirudh" />
    );
    expect(html).toContain('data-testid="voice-search-panel"');
    expect(html).toContain('data-testid="voice-waveform"');
    expect(html).toContain('data-testid="voice-lang-ta-IN"');
    expect(html).toContain('data-testid="voice-lang-en-IN"');
    expect(html).toContain('value="Anirudh"');
    expect(html).toContain('Cancel');
    expect(html).toContain('Search');
  });

  it('renders friendly error alert and unsupported notice when speech API is unavailable', () => {
    const html = renderToStaticMarkup(
      <VoiceSearchOverlay
        {...baseProps}
        isSupported={false}
        error={mapVoiceSearchError('unsupported')}
      />
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('not supported');
  });
});
