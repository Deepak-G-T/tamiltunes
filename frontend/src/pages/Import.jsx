import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ImportFlow from '../components/import/ImportFlow';

const Import = () => {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  if (!isAuthenticated) {
    return (
      <div className="max-w-3xl mx-auto p-6 text-center space-y-4">
        <Upload className="w-10 h-10 text-zinc-500 mx-auto" aria-hidden="true" />
        <h1 className="text-2xl font-bold text-white">Sign in to import songs</h1>
        <p className="text-sm text-zinc-400">Import playlists from text or CSV files after signing in.</p>
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="min-h-11 px-6 rounded-full bg-brand-500 text-black font-bold text-sm"
        >
          Sign in
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 pb-36 space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white">Import Songs</h1>
        <p className="text-sm text-zinc-400 mt-1">Paste a list or upload a .txt / .csv file (Spotify exports supported).</p>
      </div>
      <ImportFlow />
    </div>
  );
};

export default Import;
