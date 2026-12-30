import { Engine, StoryCharacter, StoryScene, StyleMode } from '../types';
import { ask } from './api';

interface Storyboard {
  characters: StoryCharacter[];
  scenes: StoryScene[];
  notice?: string;
}

interface StoryAnswer {
  characters: { name: string; description: string }[];
  scenes: { narrative: string; base_prompt: string; characters: string[] }[];
}

const newId = () => Math.random().toString(36).slice(2, 12);
const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();

/** The storyboard without AI: one scene for every sentence, for people who only use their own server. */
function splitByRules(story: string): Storyboard {
  const parts = story.split(/[.।!?\n]+/).map((s) => s.trim()).filter((s) => s.length > 20).slice(0, 8);
  const hero = { id: newId(), name: 'Main Character', description: 'Describe here what the main character looks like' };
  return {
    characters: [hero],
    scenes: (parts.length ? parts : [story.trim()]).map((text) => ({
      id: newId(), narrative: text, base_prompt: text, characterIds: [hero.id], images: [],
    })),
  };
}

export async function analyzeStory(story: string, style: StyleMode, engine: Engine): Promise<Storyboard> {
  let answer: StoryAnswer;
  try {
    answer = await ask<StoryAnswer>('story', { story, style });
  } catch (e: any) {
    if (engine !== 'own') throw e;
    return { ...splitByRules(story), notice: `The story was split sentence by sentence, without AI. ${e.message}` };
  }
  const characters = answer.characters.map((c) => ({ id: newId(), ...c }));
  const find = (name: string) => {
    const wanted = plain(name);
    return characters.find((c) => plain(c.name) === wanted)
      ?? characters.find((c) => wanted && (plain(c.name).includes(wanted) || wanted.includes(plain(c.name))));
  };
  return {
    characters,
    scenes: answer.scenes.map((s) => ({
      id: newId(),
      narrative: s.narrative,
      base_prompt: s.base_prompt,
      characterIds: [...new Set(s.characters.flatMap((name) => find(name)?.id ?? []))],
      images: [],
    })),
  };
}

export const enhancePrompt = async (prompt: string) => (await ask<{ prompt: string }>('enhance', { prompt })).prompt;
