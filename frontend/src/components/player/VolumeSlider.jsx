import React from 'react';
import { Volume2, Volume1, VolumeX } from 'lucide-react';

const VolumeSlider = ({ volume, isMuted, onVolumeChange, onToggleMute, className = '', trackClassName = 'w-20 sm:w-24' }) => {
  const currentVolume = isMuted ? 0 : volume;

  const getIcon = () => {
    if (isMuted || currentVolume === 0) {
      return <VolumeX className="w-4 h-4" />;
    }
    if (currentVolume < 0.5) {
      return <Volume1 className="w-4 h-4" />;
    }
    return <Volume2 className="w-4 h-4" />;
  };

  return (
    <div className={`flex items-center gap-2 group ${className}`} data-testid="volume-slider">
      <button
        type="button"
        onClick={onToggleMute}
        title={isMuted ? 'Unmute' : 'Mute'}
        aria-label={isMuted ? 'Unmute' : 'Mute'}
        aria-pressed={!!isMuted}
        style={{ color: 'var(--theme-text-muted)' }}
        className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-full hover:bg-white/10 transition-colors flex-shrink-0"
      >
        {getIcon()}
      </button>

      <div className={`relative h-11 flex items-center rounded-full [&:has(:focus-visible)]:ring-2 [&:has(:focus-visible)]:ring-[var(--theme-accent)] [&:has(:focus-visible)]:ring-offset-2 [&:has(:focus-visible)]:ring-offset-black ${trackClassName}`}>
        <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-colors"
            style={{ width: `${currentVolume * 100}%`, backgroundColor: 'var(--theme-accent)' }}
          />
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={currentVolume}
          onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
          aria-label="Volume"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(currentVolume * 100)}
          aria-valuetext={`${Math.round(currentVolume * 100)}%`}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer touch-pan-x"
          title={`Volume ${Math.round(currentVolume * 100)}%`}
        />
      </div>
    </div>
  );
};

export default VolumeSlider;
