import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, ChevronRight, Download, Edit2, Files, Film, Image as ImageIcon, RefreshCw, Undo2, Wand2, X } from 'lucide-react';
import { AspectRatio, GenerationSettings, StoryCharacter, StoryScene, StoryWorkflowState, StyleMode } from '../types';
import { analyzeStory } from '../services/story';
import { generateImages, picturesLeft } from '../services/api';
import { buildMasterPrompt, DEFAULT_NEGATIVE_PROMPT } from '../utils/promptBuilder';
import { downloadImage, toReference } from '../utils/image';
import { loadWork, saveWork } from '../utils/store';
import QualityPicker from './QualityPicker';

interface StoryModeProps {
    settings: GenerationSettings;
    onSettings: (settings: GenerationSettings) => void;
    setup: React.ReactNode; // How to connect the free key, while it is missing
    onKeyProblem: () => void;
    onBack: () => void;
}

const EMPTY: StoryWorkflowState = {
    stage: 'input',
    rawStory: '',
    styleMode: 'realistic',
    aspect: '16:9',
    characters: [],
    scenes: []
};

const MAX_REFERENCES = 4; // As many faces as the free model can keep in one picture
const STOPS = ['no_key', 'bad_key', 'daily_limit']; // After these errors the next picture would fail too
const ASPECTS: Record<AspectRatio, string> = {
    '16:9': '16:9 Video',
    '9:16': '9:16 Reels, Shorts',
    '1:1': '1:1 Post'
};

/** Runs a job for every item, two at a time, until one of them returns false. */
async function eachUntil<T>(items: T[], job: (item: T) => Promise<boolean>) {
    const queue = [...items];
    const worker = async () => {
        while (queue.length) if (!(await job(queue.shift()!))) queue.length = 0;
    };
    await Promise.all([worker(), worker()]);
}

const Problem: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <p role="alert" className="flex items-start gap-2 text-sm text-red-300">
        <AlertCircle size={16} className="flex-shrink-0 mt-0.5" /> <span>{children}</span>
    </p>
);

const StoryMode: React.FC<StoryModeProps> = ({ settings, onSettings, setup, onKeyProblem, onBack }) => {
    const [state, setState] = useState<StoryWorkflowState>(EMPTY);
    const [loaded, setLoaded] = useState(false);
    const [analyzing, setAnalyzing] = useState(false);
    const [runningAll, setRunningAll] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [editingCharId, setEditingCharId] = useState<string | null>(null);

    // Jobs run for a while; they always read the newest story and settings from here.
    const live = useRef({ state, settings });
    live.current = { state, settings };
    const portraits = useRef(new Map<string, Promise<string>>());

    // --- Keep the work after a reload ---

    useEffect(() => {
        loadWork<StoryWorkflowState>('story')
            .then((saved) => saved && setState({
                ...saved,
                characters: saved.characters.map(c => ({ ...c, loading: false })),
                scenes: saved.scenes.map(s => ({ ...s, loading: false }))
            }))
            .catch((e) => console.warn('The saved story could not be loaded.', e))
            .finally(() => setLoaded(true));
    }, []);

    useEffect(() => {
        if (!loaded) return;
        const timer = setTimeout(() => {
            saveWork('story', state).catch(() => setError('This browser cannot save the story. Download the pictures before you close the page.'));
        }, 400);
        return () => clearTimeout(timer);
    }, [state, loaded]);

    // --- Small helpers ---

    const update = (patch: Partial<StoryWorkflowState>) => setState(s => ({ ...s, ...patch }));
    const setCharacter = (id: string, patch: Partial<StoryCharacter>) =>
        setState(s => ({ ...s, characters: s.characters.map(c => c.id === id ? { ...c, ...patch } : c) }));
    const setScene = (id: string, change: (scene: StoryScene) => Partial<StoryScene>) =>
        setState(s => ({ ...s, scenes: s.scenes.map(x => x.id === id ? { ...x, ...change(x) } : x) }));

    const charactersOf = (scene: StoryScene) =>
        scene.characterIds.flatMap(id => live.current.state.characters.find(c => c.id === id) ?? []);

    /** The prompt that belongs to a scene, unless it was changed by hand. */
    const automaticPrompt = (scene: StoryScene) => {
        const { styleMode, aspect } = live.current.state;
        const cloud = live.current.settings.engine === 'cloud';
        const people = charactersOf(scene).map((c, i) => cloud && i < MAX_REFERENCES
            ? `${c.name} is the one in reference image ${i + 1}: same face, same hair, same clothes (${c.description})`
            : `${c.name}: ${c.description}`);
        return buildMasterPrompt([scene.base_prompt, ...people].join('. '), styleMode, aspect);
    };

    const failed = (e: any) => {
        if (e.code === 'no_key' || e.code === 'bad_key') onKeyProblem();
        return !STOPS.includes(e.code);
    };

    // --- Pictures ---

    /** Makes the portrait of a character. A second call while it runs waits for the same portrait. */
    const makePortrait = (char: StoryCharacter): Promise<string> => {
        const running = portraits.current.get(char.id);
        if (running) return running;
        const job = (async () => {
            setCharacter(char.id, { loading: true, error: undefined });
            try {
                const { images } = await generateImages({
                    prompt: buildMasterPrompt(`Close up portrait of ${char.name}, ${char.description}. Looking at the camera, plain background`, live.current.state.styleMode, '1:1', '85mm portrait lens'),
                    negative_prompt: DEFAULT_NEGATIVE_PROMPT,
                    aspect: '1:1',
                    steps: 20,
                    guidance: 7,
                    count: 1
                }, { ...live.current.settings, quality: 'fast' }); // It is only used small, so the cheap model is enough.
                setCharacter(char.id, { previewImage: images[0].data_url, loading: false });
                return images[0].data_url;
            } catch (e: any) {
                setCharacter(char.id, { loading: false, error: e.message });
                throw e;
            } finally {
                portraits.current.delete(char.id);
            }
        })();
        portraits.current.set(char.id, job);
        return job;
    };

    /** Adds one picture to a scene. Returns false when there is no point in going on. */
    const makeScene = async (sceneId: string): Promise<boolean> => {
        const scene = live.current.state.scenes.find(s => s.id === sceneId);
        if (!scene || scene.loading) return true;
        setScene(sceneId, () => ({ loading: true, error: undefined }));
        try {
            const { state: { aspect }, settings: now } = live.current;
            let references: string[] | undefined;
            if (now.engine === 'cloud') {
                const people = charactersOf(scene).slice(0, MAX_REFERENCES);
                references = await Promise.all(people.map(async c => toReference(portraits.current.has(c.id) || !c.previewImage ? await makePortrait(c) : c.previewImage)));
            }
            const { images } = await generateImages({
                prompt: scene.custom_prompt ?? automaticPrompt(scene),
                negative_prompt: DEFAULT_NEGATIVE_PROMPT,
                aspect,
                steps: 25,
                guidance: 8,
                count: 1,
                references
            }, now);
            setScene(sceneId, s => ({
                loading: false,
                images: [...s.images, ...images.map((img, i) => ({ ...img, index: (s.images.at(-1)?.index ?? 0) + i + 1 }))]
            }));
            return true;
        } catch (e: any) {
            setScene(sceneId, () => ({ loading: false, error: e.message }));
            return failed(e);
        }
    };

    const handleAnalyze = async () => {
        const { rawStory, styleMode, characters, scenes } = state;
        if (!rawStory.trim()) return;
        if ((characters.some(c => c.previewImage) || scenes.some(s => s.images.length))
            && !confirm('This makes new characters and scenes. The pictures of the old ones are deleted. Go on?')) return;
        setAnalyzing(true);
        setError(null);
        try {
            const board = await analyzeStory(rawStory, styleMode, settings.engine);
            update({ stage: 'characters', notice: undefined, ...board });
            if (settings.engine === 'cloud' || !board.notice)
                eachUntil(board.characters, c => makePortrait(c).then(() => true, failed));
        } catch (e: any) {
            failed(e);
            setError(e.message);
        } finally {
            setAnalyzing(false);
        }
    };

    const handleGenerateAll = async () => {
        setRunningAll(true);
        await eachUntil(state.scenes.filter(s => !s.images.length), (s: StoryScene) => makeScene(s.id));
        setRunningAll(false);
    };

    const handleDownloadAll = () => {
        // One after the other: browsers drop downloads that start at the same moment.
        state.scenes.flatMap((scene, n) => scene.images.map(img => ({ img, name: `eMage-S${n + 1}-${img.index}` })))
            .forEach(({ img, name }, i) => setTimeout(() => downloadImage(img.data_url, name), i * 400));
    };

    const handleStartOver = () => {
        if (confirm('Delete this story with all its pictures and start a new one?')) setState({ ...EMPTY, styleMode: state.styleMode, aspect: state.aspect });
    };

    // --- Renderers ---

    const left = { fast: picturesLeft('fast', state.aspect, 1), best: picturesLeft('best', state.aspect, 1) };

    const formatPicker = (
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Format">
            {(Object.keys(ASPECTS) as AspectRatio[]).map(ratio => (
                <button
                    key={ratio}
                    onClick={() => update({ aspect: ratio })}
                    aria-pressed={state.aspect === ratio}
                    className={`px-3 py-2 text-sm rounded-lg border transition-all ${state.aspect === ratio
                        ? 'bg-indigo-600 border-indigo-500 text-white'
                        : 'bg-gray-800 border-gray-700 text-gray-400 hover:bg-gray-750'}`}
                >
                    {ASPECTS[ratio]}
                </button>
            ))}
        </div>
    );

    const qualityPicker = settings.engine === 'cloud'
        ? <QualityPicker value={settings.quality} onChange={quality => onSettings({ ...settings, quality })} left={left} />
        : <p className="text-sm text-gray-500">Pictures come from your server.</p>;

    if (state.stage === 'input') {
        return (
            <div className="flex flex-col min-h-screen max-w-3xl mx-auto p-8">
                <button
                    onClick={onBack}
                    className="self-start text-gray-500 hover:text-indigo-400 flex items-center gap-2 mb-4 transition-colors"
                >
                    <ArrowLeft size={18} /> <span className="text-sm font-semibold">Back to Classic</span>
                </button>

                <div className="mb-8 text-center">
                    <h1 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-indigo-400 to-purple-400 mb-2">
                        Story to eMage
                    </h1>
                    <p className="text-gray-400">Transform Hindi stories into cinematic visual storyboards.</p>
                </div>

                {setup}

                <div className="space-y-6 flex-1">
                    <div className="space-y-2">
                        <label htmlFor="story" className="text-sm font-medium text-gray-300">Paste your Story (Hindi/English)</label>
                        <textarea
                            id="story"
                            value={state.rawStory}
                            onChange={e => update({ rawStory: e.target.value })}
                            placeholder="Ek samay ki baat hai..."
                            className="w-full h-64 bg-gray-800 border border-gray-700 rounded-xl p-4 text-gray-100 focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        {(['realistic', 'mythic'] as StyleMode[]).map(mode => (
                            <button
                                key={mode}
                                onClick={() => update({ styleMode: mode })}
                                aria-pressed={state.styleMode === mode}
                                className={`p-6 rounded-xl border transition-all flex flex-col items-center gap-3
                                    ${state.styleMode === mode
                                    ? 'bg-indigo-900/30 border-indigo-500 ring-1 ring-indigo-500'
                                    : 'bg-gray-800 border-gray-700 hover:bg-gray-750'}
                                `}
                            >
                                <span className="capitalize font-bold text-lg text-white">{mode}</span>
                                <span className="text-xs text-gray-400 text-center">
                                    {mode === 'realistic' ? 'Cinematic lighting, photorealistic' : 'Divine aura, glowing, ancient epic art'}
                                </span>
                            </button>
                        ))}
                    </div>

                    {formatPicker}
                    {error && <Problem>{error}</Problem>}

                    <button
                        onClick={handleAnalyze}
                        disabled={analyzing || !state.rawStory.trim()}
                        className="w-full py-4 bg-gradient-to-r from-indigo-600 to-purple-600 rounded-xl font-bold text-white shadow-lg hover:scale-[1.01] transition-transform disabled:opacity-50 disabled:hover:scale-100 flex items-center justify-center gap-2"
                    >
                        {analyzing ? (
                            <>
                                <RefreshCw className="animate-spin" /> Analyzing Story...
                            </>
                        ) : (
                            <>
                                <Wand2 /> Analyze & Detect Characters
                            </>
                        )}
                    </button>
                    {state.scenes.length > 0 && !analyzing && (
                        <button onClick={() => update({ stage: 'scenes' })} className="w-full py-3 rounded-xl border border-gray-700 text-gray-300 hover:bg-gray-800">
                            Back to the story board
                        </button>
                    )}
                </div>
            </div>
        );
    }

    if (state.stage === 'characters') {
        return (
            <div className="flex flex-col min-h-screen bg-gray-950">
                <div className="p-4 border-b border-gray-800 flex items-center justify-between bg-gray-900 sticky top-0 z-20">
                    <button onClick={() => update({ stage: 'input' })} className="text-gray-400 hover:text-white flex items-center gap-1">
                        <ArrowLeft size={16}/> Back
                    </button>
                    <h2 className="font-bold text-lg">Character Workshop</h2>
                    <button
                        onClick={() => update({ stage: 'scenes' })}
                        className="px-6 py-2 bg-indigo-600 rounded-full text-white font-medium hover:bg-indigo-500 transition-colors flex items-center gap-2"
                    >
                        Next: Scene Board <ChevronRight size={16} />
                    </button>
                </div>

                <div className="flex-1 p-8">
                    <div className="max-w-6xl mx-auto">
                        {setup}
                        {state.notice && <div className="mb-6"><Problem>{state.notice}</Problem></div>}
                        <p className="mb-6 text-sm text-gray-400">
                            {settings.engine === 'cloud'
                                ? 'These portraits are used in every scene, so that the faces stay the same. Make a new one until you like it.'
                                : 'Your server gets the descriptions as text, so faces can change from scene to scene.'}
                        </p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            {state.characters.map(char => (
                                <div key={char.id} className="bg-gray-800/50 border border-gray-700 rounded-xl p-4 flex gap-4 hover:border-gray-600 transition-colors">
                                    <div className="w-40 h-40 flex-shrink-0 bg-gray-900 rounded-lg overflow-hidden relative border border-gray-700">
                                        {char.previewImage && <img src={char.previewImage} alt={char.name} className={`w-full h-full object-cover ${char.loading ? 'opacity-30' : ''}`} />}
                                        {(char.loading || !char.previewImage) && (
                                            <div className="absolute inset-0 flex items-center justify-center text-gray-400">
                                                {char.loading ? <RefreshCw className="animate-spin" /> : <ImageIcon />}
                                            </div>
                                        )}
                                        <button
                                            className="absolute bottom-1 right-1 p-2 bg-black/60 text-white rounded-full hover:bg-indigo-600 disabled:opacity-40"
                                            title="Make a new portrait"
                                            aria-label={`Make a new portrait of ${char.name}`}
                                            disabled={char.loading}
                                            onClick={() => makePortrait(char).catch(failed)}
                                        >
                                            <RefreshCw size={14} />
                                        </button>
                                    </div>

                                    <div className="flex-1 min-w-0 space-y-2">
                                        <div className="flex justify-between items-center">
                                            <h3 className="font-bold text-lg text-indigo-300">{char.name}</h3>
                                            <button
                                                onClick={() => setEditingCharId(editingCharId === char.id ? null : char.id)}
                                                className="text-gray-400 hover:text-white flex items-center gap-1 text-xs font-semibold"
                                            >
                                                {editingCharId === char.id
                                                    ? <><Check size={16} className="text-green-400" /> Done</>
                                                    : <><Edit2 size={16} /> Edit</>}
                                            </button>
                                        </div>

                                        {editingCharId === char.id ? (
                                            <textarea
                                                value={char.description}
                                                aria-label={`What ${char.name} looks like`}
                                                onChange={(e) => setCharacter(char.id, { description: e.target.value })}
                                                className="w-full h-24 bg-gray-900 border border-gray-600 rounded p-2 text-sm text-gray-200 focus:border-indigo-500 outline-none"
                                            />
                                        ) : (
                                            <p className="text-sm text-gray-400 leading-relaxed">{char.description}</p>
                                        )}
                                        {char.error && <Problem>{char.error}</Problem>}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    const missing = state.scenes.filter(s => !s.images.length).length;

    return (
        <div className="flex flex-col min-h-screen bg-gray-950">
            <div className="p-4 border-b border-gray-800 flex flex-wrap items-center justify-between gap-3 bg-gray-900 sticky top-0 z-20">
                <button onClick={() => update({ stage: 'characters' })} className="text-gray-400 hover:text-white flex items-center gap-1">
                    <ArrowLeft size={16}/> Characters
                </button>
                <h2 className="font-bold text-lg">Story Board</h2>
                <div className="flex flex-wrap gap-2">
                    <button
                        onClick={handleGenerateAll}
                        disabled={runningAll || !missing}
                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold rounded-lg flex items-center gap-2 transition-all disabled:opacity-50"
                    >
                        {runningAll ? <RefreshCw className="animate-spin" size={14}/> : <Film size={14}/>}
                        {missing ? `Generate all (${missing})` : 'All scenes are ready'}
                    </button>
                    <button
                        onClick={handleDownloadAll}
                        disabled={state.scenes.every(s => s.images.length === 0)}
                        className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-white text-sm font-bold rounded-lg border border-gray-700 flex items-center gap-2 transition-all disabled:opacity-50"
                    >
                        <Files size={14}/> Download All
                    </button>
                    <button
                        onClick={handleStartOver}
                        disabled={runningAll}
                        className="text-sm text-red-300 hover:text-red-200 border border-red-900/50 bg-red-900/20 px-3 py-2 rounded-lg disabled:opacity-50"
                    >
                        Start Over
                    </button>
                </div>
            </div>

            <div className="flex-1 p-6">
                <div className="max-w-5xl mx-auto space-y-12">
                    <div>
                        {setup}
                        {error && <div className="mb-4"><Problem>{error}</Problem></div>}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                            {formatPicker}
                            {qualityPicker}
                        </div>
                    </div>
                    {state.scenes.map((scene, n) => (
                        <div key={scene.id} className="flex items-start gap-4 border-b border-gray-800 pb-12 last:border-0">
                            <div className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center font-bold text-white shrink-0">
                                {n + 1}
                            </div>
                            <div className="flex-1 min-w-0 space-y-4">
                                <p className="text-gray-300 italic bg-gray-800/40 p-3 rounded-lg border border-gray-700/50">{scene.narrative || scene.base_prompt}</p>

                                <div className="flex flex-wrap items-center gap-2 text-sm">
                                    <span className="text-gray-500">In the picture:</span>
                                    {state.characters.map(c => {
                                        const inside = scene.characterIds.includes(c.id);
                                        return (
                                            <button
                                                key={c.id}
                                                aria-pressed={inside}
                                                onClick={() => setScene(scene.id, s => ({ characterIds: inside ? s.characterIds.filter(id => id !== c.id) : [...s.characterIds, c.id] }))}
                                                className={`px-3 py-1 rounded-full border ${inside ? 'bg-indigo-600 border-indigo-500 text-white' : 'border-gray-700 text-gray-400 hover:bg-gray-800'}`}
                                            >
                                                {c.name}
                                            </button>
                                        );
                                    })}
                                </div>

                                <div>
                                    <div className="flex flex-wrap justify-between items-end gap-2 mb-2">
                                        <label htmlFor={`prompt-${scene.id}`} className="text-sm text-gray-400">
                                            Prompt {scene.custom_prompt === undefined ? '(follows the characters)' : '(changed by you)'}
                                        </label>
                                        <div className="flex gap-2">
                                            {scene.custom_prompt !== undefined && (
                                                <button
                                                    onClick={() => setScene(scene.id, () => ({ custom_prompt: undefined }))}
                                                    className="px-3 py-1.5 text-sm text-gray-300 border border-gray-700 rounded hover:bg-gray-800 flex items-center gap-2"
                                                >
                                                    <Undo2 size={14} /> Automatic prompt
                                                </button>
                                            )}
                                            <button
                                                onClick={() => makeScene(scene.id)}
                                                disabled={scene.loading}
                                                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold rounded shadow-lg flex items-center gap-2 transition-all disabled:opacity-50"
                                            >
                                                {scene.loading ? <RefreshCw className="animate-spin" size={14}/> : <ImageIcon size={14}/>}
                                                {scene.loading ? 'Generating...' : scene.images.length > 0 ? 'One more version' : 'Generate Scene'}
                                            </button>
                                        </div>
                                    </div>
                                    <textarea
                                        id={`prompt-${scene.id}`}
                                        value={scene.custom_prompt ?? automaticPrompt(scene)}
                                        onChange={(e) => {
                                            const custom_prompt = e.target.value;
                                            setScene(scene.id, () => ({ custom_prompt }));
                                        }}
                                        className="w-full h-24 bg-gray-900 border border-gray-700 rounded-lg p-3 text-xs text-gray-400 focus:text-gray-200 focus:border-indigo-500 outline-none"
                                    />
                                </div>

                                {scene.error && <Problem>{scene.error}</Problem>}

                                {scene.images.length > 0 && (
                                    <div className="flex flex-wrap items-start gap-3">
                                        {scene.images.map((img) => (
                                            <figure key={img.index} className={`relative rounded-lg overflow-hidden border border-gray-700 ${scene.images.length > 1 ? 'max-w-[min(100%,29rem)]' : 'max-w-full'}`}>
                                                <img src={img.data_url} alt={`Scene ${n + 1}, version ${img.index}`} className="block max-h-[70vh] max-w-full" />
                                                <div className="absolute bottom-2 right-2 flex gap-2">
                                                    <button
                                                        onClick={() => downloadImage(img.data_url, `eMage-S${n + 1}-${img.index}`)}
                                                        className="p-2 bg-black/60 rounded-full text-white hover:bg-indigo-600"
                                                        title="Download"
                                                        aria-label={`Download scene ${n + 1}, version ${img.index}`}
                                                    >
                                                        <Download size={16} />
                                                    </button>
                                                    <button
                                                        onClick={() => setScene(scene.id, s => ({ images: s.images.filter(x => x.index !== img.index) }))}
                                                        className="p-2 bg-black/60 rounded-full text-white hover:bg-red-600"
                                                        title="Remove"
                                                        aria-label={`Remove scene ${n + 1}, version ${img.index}`}
                                                    >
                                                        <X size={16} />
                                                    </button>
                                                </div>
                                            </figure>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default StoryMode;
