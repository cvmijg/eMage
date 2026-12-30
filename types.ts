export type AspectRatio = "9:16" | "16:9" | "1:1";
export type StyleMode = "realistic" | "mythic";

/** cloud = free Cloudflare models, own = your own Diffusers server (backendUrl). */
export type Engine = "cloud" | "own";
/** fast = FLUX.2 klein 4B, best = FLUX.2 klein 9B in Full HD. */
export type Quality = "fast" | "best";

export type ApiErrorCode = "no_key" | "bad_key" | "daily_limit" | "busy" | "failed";

export interface GenerationSettings {
  aspect: AspectRatio;
  styleMode: StyleMode;
  engine: Engine;
  quality: Quality;
  steps: number;
  guidance: number;
  count: number;
  seed: number | null;
  backendUrl: string;
}

export interface GenRequest {
  prompt: string;
  negative_prompt?: string;
  aspect: AspectRatio;
  count?: number;
  seed?: number | null;
  steps?: number;
  guidance?: number;
  /** Small pictures of the characters, so that the faces stay the same (cloud only). */
  references?: string[];
}

export interface GeneratedImage {
  index: number;
  seed: number;
  data_url: string;
}

/* --- Story & Chat Types --- */

export type StoryLength = 'short' | 'medium' | 'long';
export type StoryTone = 'neutral' | 'whimsical' | 'dark' | 'mythic' | 'sci-fi' | 'romantic';

export interface StorySettings {
  length: StoryLength;
  tone: StoryTone;
}

export interface ChatMessage {
    role: 'user' | 'model';
    text: string;
    timestamp: number;
}

/* --- Story to eMage Workflow Types --- */

export interface StoryCharacter {
  id: string;
  name: string;
  description: string; // 1-line English visual description
  previewImage?: string; // Data URL, also the reference for the scenes
  loading?: boolean;
  error?: string;
}

export interface StoryScene {
  id: string;
  narrative: string; // The part of the story this scene covers
  base_prompt: string; // The action specific to the scene
  characterIds: string[]; // Who is in the picture
  custom_prompt?: string; // Set when the prompt was changed by hand
  images: GeneratedImage[];
  loading?: boolean;
  error?: string;
}

export interface StoryWorkflowState {
  stage: 'input' | 'characters' | 'scenes';
  rawStory: string;
  styleMode: StyleMode;
  aspect: AspectRatio;
  characters: StoryCharacter[];
  scenes: StoryScene[];
  notice?: string;
}
