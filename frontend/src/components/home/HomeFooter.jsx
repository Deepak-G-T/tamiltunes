import React from 'react';
import { Link } from 'react-router-dom';
import { Music2 } from 'lucide-react';

/**
 * Section K: Minimal Premium Footer.
 * Links only to verified existing routes without inventing company or contact details.
 */
const HomeFooter = () => {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-10 pt-8 pb-6 border-t border-white/[0.08] text-xs text-[#71717A] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-center gap-2.5">
        <span className="w-7 h-7 rounded-md bg-gradient-to-tr from-[#be123c] to-[#e11d48] flex items-center justify-center flex-shrink-0">
          <Music2 className="w-4 h-4 text-white" aria-hidden="true" />
        </span>
        <div>
          <p className="text-sm font-semibold text-[#FAFAFA] tracking-tight">TamilTune</p>
          <p className="text-[11px] text-[#71717A]">Pure Tamil music discovery &amp; streaming.</p>
        </div>
      </div>

      <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-4 text-xs text-[#A1A1AA]">
        <Link to="/welcome" className="hover:text-white transition-colors">About</Link>
        <Link to="/discover" className="hover:text-white transition-colors">AI Discovery</Link>
        <Link to="/explore" className="hover:text-white transition-colors">Explore</Link>
        <Link to="/privacy" className="hover:text-white transition-colors">Privacy &amp; Terms</Link>
        <span className="text-[#71717A]">&copy; {year} TamilTune</span>
      </nav>
    </footer>
  );
};

export default HomeFooter;
