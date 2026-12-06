import { resolveModelRequestConfig, type AiConfig } from "@/stores/use-config-store";
import { requestImageQuestion, type AiTextMessage } from "@/services/api/image";

export type PromptOptimizerModality = "image" | "video";
export type PromptOptimizerLanguage = "en" | "zh" | "bilingual";

export type PromptOptimizerPreset = {
    key: string;
    labelKey: string;
    descKey: string;
    instruction: string;
};

export const IMAGE_OPTIMIZER_PRESETS: PromptOptimizerPreset[] = [
    {
        key: "universal",
        labelKey: "canvas.promptOptimizer.presets.universal",
        descKey: "canvas.promptOptimizer.presets.universalDesc",
        instruction: "Balanced artistic enhancement. Elaborate vivid subject details, physical textures, layered composition, dramatic lighting, and natural depth while staying strictly faithful to the original core idea.",
    },
    {
        key: "cinematic",
        labelKey: "canvas.promptOptimizer.presets.cinematic",
        descKey: "canvas.promptOptimizer.presets.cinematicDesc",
        instruction: "Cinematic photograph shot on ARRI Alexa with 35mm/85mm anamorphic lens, f/1.4 aperture, shallow depth of field, creamy bokeh, volumetric lighting, film grain, and Kodak 2383 color grading.",
    },
    {
        key: "anime",
        labelKey: "canvas.promptOptimizer.presets.anime",
        descKey: "canvas.promptOptimizer.presets.animeDesc",
        instruction: "High-end Japanese animation feature film aesthetic, Makoto Shinkai and Kyoto Animation inspired, luminous atmospheric lighting, sharp cel shading, vibrant color palettes, emotive composition.",
    },
    {
        key: "3d_render",
        labelKey: "canvas.promptOptimizer.presets.3d_render",
        descKey: "canvas.promptOptimizer.presets.3d_renderDesc",
        instruction: "Unreal Engine 5 and Octane Render 3D masterpiece, ray-traced global illumination, subsurface scattering, physically based rendering (PBR), micro-surface displacement, cinematic studio lighting.",
    },
    {
        key: "concise",
        labelKey: "canvas.promptOptimizer.presets.concise",
        descKey: "canvas.promptOptimizer.presets.conciseDesc",
        instruction: "Concise, highly structured prompt. Eliminate fluff words, correct grammar, arrange high-weight visual keywords in optimal order (Subject, Setting, Lighting, Medium) without excessive length.",
    },
];

export const VIDEO_OPTIMIZER_PRESETS: PromptOptimizerPreset[] = [
    {
        key: "cinematic_motion",
        labelKey: "canvas.promptOptimizer.presets.cinematic_motion",
        descKey: "canvas.promptOptimizer.presets.cinematic_motionDesc",
        instruction: "Focus on complex camera choreography. The first sentence MUST clearly state the camera motion (e.g. slow cinematic push-in, low-angle tracking dolly shot, dynamic 360-degree orbit, or drone flyover), followed by seamless character action and cinematic 24fps motion blur.",
    },
    {
        key: "natural_dynamics",
        labelKey: "canvas.promptOptimizer.presets.natural_dynamics",
        descKey: "canvas.promptOptimizer.presets.natural_dynamicsDesc",
        instruction: "Focus on environmental physics and fluid motion. Emphasize organic movement: wind rustling clothing and hair, flowing water ripples, drifting smoke/mist, shifting cast shadows, natural kinetic momentum.",
    },
    {
        key: "temporal_story",
        labelKey: "canvas.promptOptimizer.presets.temporal_story",
        descKey: "canvas.promptOptimizer.presets.temporal_storyDesc",
        instruction: "Focus on sequential temporal storytelling across a 5 to 10 second span. Explicitly describe the initial state, the movement/transformation, and the resolution or culmination, maintaining character consistency.",
    },
    {
        key: "fast_action",
        labelKey: "canvas.promptOptimizer.presets.fast_action",
        descKey: "canvas.promptOptimizer.presets.fast_actionDesc",
        instruction: "High-octane dynamic action with rapid pacing, aggressive camera tracking, intense kinetic speed, directional motion blur, and high visual impact.",
    },
];

export type OptimizePromptParams = {
    prompt: string;
    modality: PromptOptimizerModality;
    preset?: string;
    language?: PromptOptimizerLanguage;
    customInstruction?: string;
    config: AiConfig;
    signal?: AbortSignal;
    onDelta?: (chunk: string) => void;
};

/**
 * Builds system prompt specifically tailored for image generation prompt engineering.
 */
function buildImageSystemPrompt(presetInstruction: string, language: PromptOptimizerLanguage): string {
    const langRule =
        language === "zh"
            ? "OUTPUT LANGUAGE: Output the final prompt in fluent, descriptive Chinese (中文)."
            : language === "bilingual"
              ? "OUTPUT LANGUAGE: Output the prompt in English first, followed by a newline and the Chinese translation in parentheses: e.g. '[English prompt]\\n([中文提示词])'."
              : "OUTPUT LANGUAGE: Output the final prompt in rich, professional English (as international image diffusion models like FLUX, Midjourney, and SDXL perform best in English).";

    return `You are an elite visual prompt engineering director specialized in state-of-the-art AI image generation models (FLUX.1, Midjourney v6, Stable Diffusion 3.5, Ideogram, DALL-E 3).

Your task: Transform the user's rough or simple input into an exceptional, visually evocative, highly descriptive generation prompt.

CORE PRINCIPLES:
1. STRUCTURE:
   - Subject & Specifics: Describe physical traits, costume, posture, facial expression, and tactile materials in vivid detail.
   - Environment & Space: Establish foreground, midground, background, spatial depth, and setting context.
   - Lighting & Ambience: Specify lighting direction (e.g., rim light, softbox, chiaroscuro, golden hour, volumetric god rays) and mood.
   - Photographic / Camera Specs: Specify shot scale (e.g., extreme close-up, wide establishing shot), camera angle, lens optics (e.g., shot on 35mm/85mm f/1.4, shallow depth of field, creamy bokeh).
   - Style & Medium: State the exact artistic medium, color harmony, and texture.
2. NO SPAM KEYWORDS: Avoid meaningless buzzwords like "8k, masterpiece, hyperrealistic, trending on artstation". Use descriptive, precise prose instead.
3. CANVAS REFERENCE PRESERVATION:
   - If the user prompt contains resource reference tags like "@Image 1", "@Text 1", or "@[node:...]", you MUST PRESERVE these reference tags in the output prompt at the appropriate grammatical position corresponding to the referenced subject.
4. STYLE PRESET INSTRUCTION:
   ${presetInstruction}
5. ${langRule}

CRITICAL: Return ONLY the final optimized prompt text. Do NOT include greetings, preamble ("Here is your prompt:"), conversational filler, or markdown quotes.`;
}

/**
 * Builds system prompt specifically tailored for video generation prompt engineering.
 */
function buildVideoSystemPrompt(presetInstruction: string, language: PromptOptimizerLanguage): string {
    const langRule =
        language === "zh"
            ? "OUTPUT LANGUAGE: Output the final video prompt in descriptive Chinese (中文)."
            : language === "bilingual"
              ? "OUTPUT LANGUAGE: Output the video prompt in English first, followed by a newline and the Chinese translation in parentheses: e.g. '[English prompt]\\n([中文提示词])'."
              : "OUTPUT LANGUAGE: Output the final video prompt in fluent English (as video diffusion models like Sora, Runway Gen-3, Kling, Minimax, and Luma perform best in English).";

    return `You are a visionary cinematographer and prompt director specializing in state-of-the-art AI video generation models (Sora, Runway Gen-3 Alpha, Kling 1.5, Luma Dream Machine, Minimax Hailuo, Pika).

Your task: Transform the user's idea into an extraordinary video prompt engineered for temporal coherence, dynamic motion, and cinematic quality.

CORE VIDEO PRINCIPLES:
1. CAMERA MOVEMENT FIRST:
   - The opening sentence MUST clearly dictate the camera motion (e.g. "Slow cinematic push-in shot...", "Low-angle tracking dolly shot following...", "Sweeping drone aerial shot descending towards...").
2. TEMPORAL ACTION & CONTINUITY:
   - Videos happen across 5-10 seconds. Clearly articulate the progression of action: what happens at the start, how the subject moves or changes, and how the clip resolves.
3. PHYSICAL & ENVIRONMENTAL DYNAMICS:
   - Always integrate natural physical motion: wind blowing through hair or fabric, water reflections, falling rain, drifting smoke, moving background elements.
4. CINEMATIC TEXTURE:
   - Describe lighting shifts, natural 24fps motion blur, and filmic atmospheric color grading.
5. CANVAS REFERENCE PRESERVATION:
   - If the user prompt contains resource reference tags like "@Image 1", "@Text 1", or "@[node:...]", you MUST PRESERVE these reference tags in the output prompt.
6. STYLE PRESET INSTRUCTION:
   ${presetInstruction}
7. ${langRule}

CRITICAL: Return ONLY the final optimized video prompt text. Do NOT include greetings, explanations, or quotes.`;
}

/**
 * Optimizes a user prompt using the configured text LLM with streaming support.
 */
export async function optimizePrompt(params: OptimizePromptParams): Promise<string> {
    const { prompt, modality, preset, language = "en", customInstruction, config, signal, onDelta } = params;
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) return "";

    const presets = modality === "video" ? VIDEO_OPTIMIZER_PRESETS : IMAGE_OPTIMIZER_PRESETS;
    const selectedPreset = presets.find((p) => p.key === preset) || presets[0];

    let presetInstruction = selectedPreset.instruction;
    if (customInstruction?.trim()) {
        presetInstruction += ` Additional user requirements: "${customInstruction.trim()}".`;
    }

    const systemPrompt =
        modality === "video"
            ? buildVideoSystemPrompt(presetInstruction, language)
            : buildImageSystemPrompt(presetInstruction, language);

    const userContent = `Original prompt to optimize:\n"""\n${cleanPrompt}\n"""`;

    const messages: AiTextMessage[] = [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
    ];

    // Build dedicated config targeting the text model for prompt optimization
    const textConfig: AiConfig = {
        ...config,
        model: resolveModelRequestConfig(config, config.textModel).model || config.textModel || config.model,
    };

    let accumulatedText = "";
    const handleDelta = (chunk: string) => {
        accumulatedText += chunk;
        onDelta?.(accumulatedText);
    };

    const result = await requestImageQuestion(textConfig, messages, handleDelta, { signal });
    return (result || accumulatedText).trim();
}
