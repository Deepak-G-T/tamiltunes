import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, ListStart, ListPlus, ListMusic, User as UserIcon, Radio, Trash2, Disc3, Sparkles, Info, Flag, ExternalLink } from 'lucide-react';
import BottomSheet from './BottomSheet';
import SongInfoSheet from './SongInfoSheet';
import SongReportDialog from './SongReportDialog';
import { useAudio } from '../../context/AudioContext';
import { normalizeSongMetadata } from '../../lib/songMetadata';
import { buildOpenLinks } from '../../lib/openInServices';

const Ctx = createContext({ open: () => {} });

/** `const { open } = useSongActions(); open(song, { onAddToPlaylist, onRemoveFromPlaylist })` shows the actions menu for a song. */
export const useSongActions = () => useContext(Ctx);

const Row = ({ icon: Icon, children, onClick, className = 'text-white' }) => (
  <button
    type="button" role="menuitem" onClick={onClick}
    className={`press w-full flex items-center gap-3 px-3 py-3 rounded-lg text-left text-[15px] font-medium hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none ${className}`}
  >
    <Icon className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
    <span className="flex-1">{children}</span>
  </button>
);

const SongActionsSheet = ({ target, onClose, onOpenInfo, onOpenReport }) => {
  const navigate = useNavigate();
  const { startRadio, playNext, addToQueue } = useAudio();
  if (!target) return null;
  const { song, onAddToPlaylist, onRemoveFromPlaylist, onOpenPlayerStyle, onOpenDynamicTheme } = target;
  const meta = normalizeSongMetadata(song);
  const go = (fn) => () => { onClose(); fn(); };
  const openLinks = buildOpenLinks(meta);
  const openExternal = (url) => () => { onClose(); window.open(url, '_blank', 'noopener,noreferrer'); };

  return (
    <BottomSheet open onClose={onClose} title={meta.title} subtitle={meta.artist}>
      <div role="menu" aria-label={`Actions for ${meta.title}`} className="py-2">
        <Row icon={Play} onClick={go(() => startRadio(song))}>Play now</Row>
        <Row icon={Radio} onClick={go(() => startRadio(song))}>Start radio from this song</Row>
        <Row icon={ListStart} onClick={go(() => { playNext(song); })}>Play next</Row>
        <Row icon={ListPlus} onClick={go(() => { addToQueue(song); })}>Add to queue</Row>
        {onAddToPlaylist && <Row icon={ListMusic} onClick={go(() => onAddToPlaylist(song))}>Add to playlist</Row>}
        {onRemoveFromPlaylist && <Row icon={Trash2} className="text-rose-400" onClick={go(() => onRemoveFromPlaylist(song))}>Remove from playlist</Row>}
        {onOpenPlayerStyle && <Row icon={Disc3} onClick={go(onOpenPlayerStyle)}>Player style</Row>}
        {onOpenDynamicTheme && <Row icon={Sparkles} onClick={go(onOpenDynamicTheme)}>Dynamic theme</Row>}
        {openLinks.map((l) => <Row key={l.id} icon={ExternalLink} onClick={openExternal(l.url)}>{l.label}</Row>)}
        <Row icon={Info} onClick={go(() => onOpenInfo(song))}>Song info</Row>
        <Row icon={Flag} onClick={go(() => onOpenReport(song))}>Report a problem</Row>
        {meta.primaryArtist && (
          <Row icon={UserIcon} onClick={go(() => navigate(`/search?q=${encodeURIComponent(meta.primaryArtist)}`))}>Go to artist</Row>
        )}
      </div>
    </BottomSheet>
  );
};

export function SongActionsProvider({ children }) {
  const [target, setTarget] = useState(null);
  const [infoSong, setInfoSong] = useState(null);
  const [reportSong, setReportSong] = useState(null);
  const open = useCallback((song, opts = {}) => setTarget({ song, ...opts }), []);
  const value = useMemo(() => ({ open }), [open]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <SongActionsSheet
        target={target}
        onClose={() => setTarget(null)}
        onOpenInfo={(song) => setInfoSong(song)}
        onOpenReport={(song) => setReportSong(song)}
      />
      <SongInfoSheet song={infoSong} open={Boolean(infoSong)} onClose={() => setInfoSong(null)} />
      <SongReportDialog song={reportSong} open={Boolean(reportSong)} onClose={() => setReportSong(null)} />
    </Ctx.Provider>
  );
}
