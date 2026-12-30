import React, { useCallback, useEffect, useState } from 'react';
import { Image as ImageIcon, Wand2, Terminal, AlertCircle, ChevronDown, Film } from 'lucide-react';
import { GeneratedImage, GenerationSettings } from './types';
import { buildMasterPrompt, DEFAULT_NEGATIVE_PROMPT } from './utils/promptBuilder';
import { CloudStatus, cloudStatus, generateImages, picturesLeft } from './services/api';
import { enhancePrompt } from './services/story';
import { loadWork, saveWork } from './utils/store';
import SettingsPanel from './components/SettingsPanel';
import ImageGallery from './components/ImageGallery';
import SetupNotice from './components/SetupNotice';
import StoryMode from './components/StoryMode';

type AppMode = 'classic' | 'story';

const SETTINGS_KEY = 'emage-settings';
const DEFAULTS: GenerationSettings = {
  aspect: '9:16',
  styleMode: 'realistic',
  engine: 'cloud',
  quality: 'fast',
  steps: 28,
  guidance: 8.5,
  count: 1,
  seed: null,
  backendUrl: "http://localhost:8000/generate"
};

const loadSettings = (): GenerationSettings => {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
};

const App: React.FC = () => {
  const [mode, setMode] = useState<AppMode>('classic');
  const [settings, setSettings] = useState<GenerationSettings>(loadSettings);
  const [cloud, setCloud] = useState<CloudStatus | null>(null);

  // Classic Mode State
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<GeneratedImage[]>([]);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false); // Only matters on phones

  const checkCloud = useCallback(async () => setCloud(await cloudStatus()), []);

  useEffect(() => {
    checkCloud();
    loadWork<{ prompt: string; results: GeneratedImage[] }>('classic')
      .then((saved) => {
        if (!saved) return;
        setPrompt((now) => now || saved.prompt);
        setResults((now) => (now.length ? now : saved.results));
      })
      .catch((e) => console.warn('The last pictures could not be loaded.', e));
  }, [checkCloud]);

  useEffect(() => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)), [settings]);

  const handleMagicPrompt = async () => {
    if (!prompt.trim()) return;
    setIsEnhancing(true);
    setError(null);
    try {
      setPrompt(await enhancePrompt(prompt));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleGenerateImage = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const { images, warning } = await generateImages({
        prompt: buildMasterPrompt(prompt, settings.styleMode, settings.aspect),
        negative_prompt: DEFAULT_NEGATIVE_PROMPT,
        aspect: settings.aspect,
        steps: settings.steps,
        guidance: settings.guidance,
        count: settings.count,
        seed: settings.seed,
      }, settings);
      setResults(images);
      if (warning) setError(warning);
      saveWork('classic', { prompt, results: images }).catch((e) => console.warn('The pictures could not be saved.', e));
    } catch (e: any) {
      setError(e.message || "Failed to generate image.");
      if (e.code === 'no_key' || e.code === 'bad_key') checkCloud();
    } finally {
      setLoading(false);
    }
  };

  const setup = settings.engine === 'cloud' && cloud && !cloud.ready ? <SetupNotice status={cloud} onCheck={checkCloud} /> : null;

  return (
    <>
    {/* Stays in place while hidden, so that running pictures are not lost */}
    <div hidden={mode !== 'story'}>
      <StoryMode settings={settings} onSettings={setSettings} setup={setup} onKeyProblem={checkCloud} onBack={() => setMode('classic')} />
    </div>
    {mode === 'classic' && (
    <div className="flex flex-col md:flex-row min-h-screen md:h-screen bg-gray-950 text-gray-100 md:overflow-hidden font-sans">

      {/* Sidebar - Settings */}
      <aside className="w-full md:w-80 border-b md:border-b-0 md:border-r border-gray-800 bg-gray-900 flex-shrink-0 flex flex-col z-20">
        <div className="p-6 pb-4 border-b border-gray-800">
           <div className="flex items-center gap-3 mb-6">
              <div className="w-8 h-8 rounded bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
                <Terminal size={18} className="text-white" />
              </div>
              <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-400">
                eMage
              </h1>
           </div>

           {/* Mode Switcher */}
           <div className="flex bg-gray-800 p-1 rounded-lg">
              <button
                aria-pressed
                className="flex-1 flex items-center justify-center gap-2 py-2 rounded text-xs font-bold bg-indigo-600 text-white shadow"
              >
                 <Wand2 size={14} /> Classic
              </button>
              <button
                 onClick={() => setMode('story')}
                 disabled={loading}
                 className="flex-1 flex items-center justify-center gap-2 py-2 rounded text-xs font-bold transition-all text-gray-400 hover:text-gray-200 disabled:opacity-50"
              >
                 <Film size={14} /> Story Mode
              </button>
           </div>

           <button
              onClick={() => setSettingsOpen(!settingsOpen)}
              aria-expanded={settingsOpen}
              className="md:hidden mt-4 w-full flex items-center justify-between text-sm text-gray-300"
           >
              Settings <ChevronDown size={18} className={settingsOpen ? 'rotate-180' : ''} />
           </button>
        </div>

        <div className={`${settingsOpen ? '' : 'hidden'} md:block flex-1 overflow-y-auto custom-scrollbar`}>
            <SettingsPanel
              settings={settings}
              onChange={setSettings}
              loading={loading}
              picturesLeft={{ fast: picturesLeft('fast', settings.aspect), best: picturesLeft('best', settings.aspect) }}
            />
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 flex flex-col relative md:overflow-y-auto bg-gray-950">

        {/* Top Bar - Prompt Input */}
        <div className="p-6 pb-2 z-10 max-w-4xl mx-auto w-full">
            {setup}
            <div className="relative">
                <textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    aria-label="Prompt"
                    placeholder="Describe your imagination... (e.g., A cyberpunk prince aiming an arrow)"
                    className="w-full h-32 bg-gray-800/50 border border-gray-700 rounded-2xl p-4 text-base focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none resize-none transition-all placeholder:text-gray-600 shadow-inner"
                    disabled={loading}
                />

                {cloud?.ready && (
                <button
                    onClick={handleMagicPrompt}
                    disabled={loading || isEnhancing || !prompt.trim()}
                    className="absolute bottom-4 right-4 text-xs flex items-center gap-1 px-3 py-1.5 rounded-full bg-gray-700 hover:bg-gray-600 text-indigo-300 disabled:opacity-50 transition-colors"
                >
                    <Wand2 size={12} className={isEnhancing ? "animate-spin" : ""} />
                    {isEnhancing ? "Enhancing..." : "Magic Prompt"}
                </button>
                )}
            </div>

            <div className="mt-4 flex justify-end">
                <button
                    onClick={handleGenerateImage}
                    disabled={loading || !prompt.trim()}
                    className={`
                        relative px-8 py-3 rounded-xl font-bold text-white shadow-lg transition-all flex items-center gap-2 disabled:opacity-50
                        ${loading
                            ? 'bg-gray-700 cursor-not-allowed'
                            : 'bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 hover:scale-[1.02] shadow-indigo-900/50'}
                    `}
                >
                    {loading ? (
                        <>
                            <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            Generating...
                        </>
                    ) : (
                        <>
                            <ImageIcon size={18} />
                            Generate
                        </>
                    )}
                </button>
            </div>
        </div>

        {/* Results Area */}
        <div className="flex-1 p-6 pt-2 w-full max-w-6xl mx-auto">

            {error && (
                <div role="alert" className="mb-6 p-4 rounded-lg bg-red-900/20 border border-red-800/50 text-red-200 flex items-center gap-3">
                    <AlertCircle size={20} className="flex-shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            <div className="mb-2 flex items-center gap-2 text-sm text-gray-500">
            {results.length > 0 && <span>Generated Results ({results.length})</span>}
            </div>

            <ImageGallery images={results} onSelect={() => {}} />

            <div className="h-10" /> {/* Spacer */}
        </div>
      </main>
    </div>
    )}
    </>
  );
};

export default App;
