import { GoogleGenAI, Chat } from "@google/genai";

const cleanJson = (text: string): string => {
    if (!text) return "{}";
    // Remove markdown code blocks
    let cleaned = text.replace(/```(?:json)?\s*/gi, "").replace(/```/g, "");
    return cleaned.trim();
};

/* --- STORY ENGINE (CHAT) --- */

const SYSTEM_INSTRUCTION = `
You are a creative director. Your goal is to help users visualize stories.
Always reply with valid JSON.
Schema:
{
  "message": "Response",
  "characters": [{ "name": "Name", "role": "Role", "appearance_hint": "Description" }],
  "scenes": [{ "scene_no": 1, "description": "Desc", "characters": ["Name"] }],
  "image_prompts": ["Prompt"]
}
`;

export class StoryEngine {
    private ai: GoogleGenAI | null = null;
    private chat: Chat | null = null;

    constructor() {
        const apiKey = process.env.API_KEY;
        if (apiKey) {
            this.ai = new GoogleGenAI({ apiKey });
        }
    }

    isConfigured(): boolean {
        return !!this.ai;
    }

    async startSession(): Promise<string> {
        if (!this.ai) {
             return JSON.stringify({ 
                 message: "API Key missing. Running in offline mode. I cannot analyze text intelligently, but I can help you format basic JSON if you paste it.", 
                 error: "Offline Mode" 
             });
        }

        try {
            this.chat = this.ai.chats.create({
                model: 'gemini-2.5-flash',
                config: {
                    systemInstruction: SYSTEM_INSTRUCTION,
                    responseMimeType: 'application/json'
                }
            });

            const response = await this.chat.sendMessage({ 
                message: "Initialize session." 
            });
            
            return cleanJson(response.text || "{}");
        } catch (error: any) {
            console.error("Failed to start story session:", error);
            return JSON.stringify({ message: "Failed to connect to AI.", error: error.message });
        }
    }

    async sendMessage(text: string): Promise<string> {
        if (!this.chat) return JSON.stringify({ message: "Session not active.", error: "No Session" });
        try {
            const response = await this.chat.sendMessage({ message: text });
            return cleanJson(response.text || "{}");
        } catch (error: any) {
             return JSON.stringify({ message: "Error processing request.", error: error.message });
        }
    }
}
