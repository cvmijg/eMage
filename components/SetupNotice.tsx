import React, { useState } from 'react';
import { KeyRound, RefreshCw } from 'lucide-react';
import { CloudStatus } from '../services/api';

interface SetupNoticeProps {
  status: CloudStatus;
  onCheck: () => Promise<void>;
}

/** Shown while the free Cloudflare key is missing or wrong. */
const SetupNotice: React.FC<SetupNoticeProps> = ({ status, onCheck }) => {
  const [checking, setChecking] = useState(false);

  const check = async () => {
    setChecking(true);
    await onCheck();
    setChecking(false);
  };

  const needsKey = status.code === 'no_key' || status.code === 'bad_key';

  return (
    <section className="mb-6 p-5 rounded-xl bg-gray-900 border border-indigo-700/60 text-sm text-gray-300" aria-label="Free pictures setup">
      <h2 className="flex items-center gap-2 text-base font-bold text-white mb-2">
        <KeyRound size={18} className="text-indigo-400" />
        {status.code === 'no_key' ? 'Connect the free pictures (once, about 3 minutes)' : 'The free pictures are not connected'}
      </h2>
      {status.message && <p className="mb-2 text-red-300">{status.message}</p>}
      {needsKey && (
        <ol className="list-decimal pl-5 space-y-1 mb-4">
          <li>
            Open{' '}
            <a className="text-indigo-400 underline" href="https://dash.cloudflare.com/?to=/:account/ai/workers-ai" target="_blank" rel="noreferrer">
              Cloudflare Workers AI
            </a>{' '}
            and sign up. It is free and needs no card.
          </li>
          <li>Choose “Use REST API”, then “Create a Workers AI API Token”.</li>
          <li>
            Paste the account ID and the token into the file <code className="text-indigo-300">.env.local</code> in the eMage folder and save it.
          </li>
        </ol>
      )}
      <button
        onClick={check}
        disabled={checking}
        className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold flex items-center gap-2 disabled:opacity-50"
      >
        <RefreshCw size={14} className={checking ? 'animate-spin' : ''} /> Check again
      </button>
    </section>
  );
};

export default SetupNotice;
