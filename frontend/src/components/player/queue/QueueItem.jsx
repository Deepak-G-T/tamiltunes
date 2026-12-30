import React, { memo, useRef, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, MoreHorizontal, X, Check, Trash2, Video } from 'lucide-react';
import SafeImage from '../../common/SafeImage';
import { formatClock, ROW_HEIGHT } from '../../../lib/queueView';
import { normalizeSongMetadata } from '../../../lib/songMetadata';

const SWIPE_REMOVE_PX = 90;

/**
 * One queued song. Tap to play. Drag the handle (mouse, touch or keyboard) to reorder. Swipe left to remove on a touch screen.
 * Keyboard (handled by the list): arrows move between rows, Enter plays, Delete removes, Alt+Up / Alt+Down reorder.
 */
const QueueItem = ({ entry, index, tabStop, selectMode, selected, onPlay, onRemove, onToggleSelect, onOpenMenu, onFocusRow }) => {
  const { song, uid, origin } = entry;
  const meta = normalizeSongMetadata(song);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isSorting, index: slot, overIndex, activeIndex } = useSortable({ id: uid, disabled: selectMode });
  const dropHere = isSorting && !isDragging && overIndex === slot && activeIndex !== slot; // where the dragged song will land
  const lineAtBottom = activeIndex < slot;
  const [dx, setDx] = useState(0);
  const dxRef = useRef(0);
  const start = useRef(null);

  const down = (e) => {
    if (e.pointerType !== 'mouse' && !selectMode) {
      dxRef.current = 0;
      start.current = { x: e.clientX, y: e.clientY, captured: false };
    }
  };
  const move = (e) => {
    const s = start.current;
    if (!s) return;
    const d = e.clientX - s.x;
    if (Math.abs(e.clientY - s.y) > Math.abs(d) + 10 && Math.abs(d) < 14) {
      start.current = null;
      dxRef.current = 0;
      setDx(0);
      return; // scrolling
    }
    if (d < -8) {
      if (!s.captured) {
        s.captured = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      const next = Math.max(d, -150);
      dxRef.current = next;
      setDx(next);
    }
  };
  const up = () => {
    if (start.current && dxRef.current <= -SWIPE_REMOVE_PX) onRemove(uid);
    start.current = null;
    dxRef.current = 0;
    setDx(0);
  };

  const tab = tabStop ? 0 : -1;
  const btn = 'rounded-full text-zinc-400 hover:text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2';
  return (
    <li
      ref={setNodeRef}
      data-queue-row=""
      data-uid={uid}
      data-testid="queue-row"
      tabIndex={tab}
      onFocus={() => onFocusRow(uid)}
      aria-label={`${song.title}, ${song.artist || song.singers || 'unknown artist'}, position ${index + 1}`}
      style={{ transform: CSS.Transform.toString(transform), transition, height: ROW_HEIGHT, zIndex: isDragging ? 5 : undefined, listStyle: 'none' }}
      className={`relative rounded-lg focus-visible:outline focus-visible:outline-2 ${isDragging ? 'scale-[1.02] shadow-2xl bg-surface-4 ring-1 opacity-95' : ''}`}
    >
      {dropHere && <span aria-hidden="true" data-testid="drop-line" style={{ backgroundColor: 'var(--theme-accent)' }} className={`absolute left-2 right-2 h-0.5 rounded-full z-10 ${lineAtBottom ? '-bottom-px' : '-top-px'}`} />}
      {/* what a left swipe reveals: it grows as the row slides away */}
      <div aria-hidden="true" className="absolute inset-0 rounded-lg bg-rose-500/20 flex items-center justify-end gap-1.5 pr-4 text-rose-300 text-xs font-bold" style={{ opacity: dx < 0 ? Math.min(1, -dx / SWIPE_REMOVE_PX) : 0 }}>
        <Trash2 className="w-4 h-4" /> Remove
      </div>
      <div
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { start.current = null; dxRef.current = 0; setDx(0); }}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, touchAction: 'pan-y', transition: dx ? 'none' : 'transform 0.18s', ...(selected ? { backgroundColor: 'rgb(var(--theme-accent-rgb) / 0.16)', borderColor: 'var(--theme-border)' } : {}) }}
        className={`group relative flex items-center gap-1 h-full px-0.5 rounded-lg bg-surface-2 hover:bg-surface-3 ${selected ? 'border' : ''} ${dx <= -SWIPE_REMOVE_PX ? 'bg-rose-500/20' : ''}`}
      >
        {selectMode ? (
          <button type="button" role="checkbox" aria-checked={selected} aria-label={`Select ${song.title}`} tabIndex={tab} onClick={() => onToggleSelect(uid)}
            style={selected ? { backgroundColor: 'var(--theme-accent)', borderColor: 'var(--theme-accent)', color: 'var(--theme-on-accent)' } : undefined}
            className={`w-6 h-6 flex-shrink-0 rounded-md border flex items-center justify-center ${selected ? '' : 'border-zinc-500 text-transparent'}`}>
            <Check className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} tabIndex={tab}
            aria-label={`Reorder ${song.title}. Press space to pick up, arrow keys to move, space to drop.`}
            style={{ touchAction: 'none' }}
            className={`${btn} w-11 h-11 inline-flex items-center justify-center cursor-grab active:cursor-grabbing flex-shrink-0`}>
            <GripVertical className="w-5 h-5" aria-hidden="true" />
          </button>
        )}

        <button type="button" tabIndex={tab} onClick={() => (selectMode ? onToggleSelect(uid) : onPlay(uid))} aria-label={selectMode ? `Select ${song.title}` : `Play ${song.title} now`}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-md focus-visible:outline focus-visible:outline-2">
          <SafeImage src={song.image} alt="" className="w-11 h-11 rounded-md object-cover flex-shrink-0 bg-surface-4" />
          <span className="min-w-0 flex-1">
            {/* the title wraps to two lines; the artists stay on one line (the full list is in the tooltip and at the top of the "..." menu) */}
            <span dir="auto" title={meta.title} className="text-sm font-semibold text-white leading-snug line-clamp-2 break-words" data-testid="queue-row-title">{meta.title}</span>
            <span dir="auto" title={meta.artist} className="flex items-center gap-1.5 text-xs text-zinc-400 leading-[1.4]" data-testid="queue-row-artist">
              {origin === 'radio' && <span style={{ backgroundColor: 'rgb(var(--theme-accent-rgb) / 0.16)', color: 'var(--theme-accent)' }} className="flex-shrink-0 px-1.5 rounded text-[10px] font-bold uppercase tracking-wide">Autoplay</span>}
              {song.videoId && <Video className="w-3.5 h-3.5 flex-shrink-0 text-zinc-300" aria-label="Has a video" role="img" data-testid="row-video-icon" />}
              <span className="truncate">{meta.artist}{song.why && <span style={{ color: 'var(--theme-accent-2)' }}> · {song.why}</span>}</span>
            </span>
          </span>
        </button>

        {/* length above, "..." below: a 44px target that does not crowd the duration */}
        <div className="flex flex-col items-center justify-center flex-shrink-0 w-11">
          <span className="text-[11px] tabular-nums text-zinc-500 leading-none mb-0.5" aria-label={`Length ${formatClock(song.duration)}`}>{formatClock(song.duration)}</span>
          {!selectMode && (
            <button type="button" tabIndex={tab} onClick={(e) => onOpenMenu(uid, e.currentTarget)} aria-haspopup="menu" aria-label={`More options for ${song.title}`} className={`${btn} w-11 h-11 inline-flex items-center justify-center`}>
              <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>
        {!selectMode && (
          <button type="button" tabIndex={tab} onClick={() => onRemove(uid)} aria-label={`Remove ${song.title} from the queue`} className={`${btn} w-11 h-11 flex-shrink-0 hidden md:inline-flex items-center justify-center hover:!text-rose-400`}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </li>
  );
};

export default memo(QueueItem);
