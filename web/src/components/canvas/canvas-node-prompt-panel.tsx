import { useEffect, useState } from "react";
import { ArrowUp, LoaderCircle, Maximize2, Square } from "lucide-react";
import { Button, Modal, Tooltip } from "antd";
import { useTranslation } from "react-i18next";

import { ModelPicker } from "@/components/model-picker";
import { defaultConfig, resolveModelForCapability, useConfigStore, useEffectiveConfig, type AiConfig } from "@/stores/use-config-store";
import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasImageSettingsPopover } from "./canvas-image-settings-popover";
import { CanvasAudioSettingsPopover, type CanvasAudioSettingKey } from "./canvas-audio-settings-popover";
import { CanvasPromptChipInput } from "./canvas-prompt-chip-input";
import { CanvasPromptOptimizerPopover } from "./canvas-prompt-optimizer-popover";
import { CanvasVideoSettingsPopover } from "./canvas-video-settings-popover";
import { CanvasTextSettingsPopover } from "./canvas-text-settings-popover";
import { CanvasNodeType, type CanvasGenerationMode, type CanvasNodeData } from "@/types/canvas";
import type { CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";

export type CanvasNodeGenerationMode = CanvasGenerationMode;

type CanvasNodePromptPanelProps = {
    node: CanvasNodeData;
    isRunning: boolean;
    onPromptChange: (nodeId: string, prompt: string) => void;
    onConfigChange: (nodeId: string, patch: Partial<CanvasNodeData["metadata"]>) => void;
    onGenerate: (nodeId: string, mode: CanvasNodeGenerationMode, prompt: string) => void;
    onStop: (nodeId: string) => void;
    mentionReferences?: CanvasResourceReference[];
    onImageSettingsOpenChange?: (open: boolean) => void;
    modeOverride?: CanvasNodeGenerationMode; // Plugin nodes set their generation type through useBuiltinPanel.mode.
};

export function CanvasNodePromptPanel({ node, isRunning, onPromptChange, onConfigChange, onGenerate, onStop, mentionReferences = [], onImageSettingsOpenChange, modeOverride }: CanvasNodePromptPanelProps) {
    const { t } = useTranslation();
    const globalConfig = useEffectiveConfig();
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const themeName = useThemeStore((state) => state.theme);
    const theme = canvasThemes[themeName];
    const isDark = themeName === "dark";
    const mode = modeOverride ?? defaultMode(node.type);
    const config = buildNodeConfig(globalConfig, node, mode);
    const hasTextContent = node.type === CanvasNodeType.Text && Boolean(node.metadata?.content?.trim());
    const hasImageContent = node.type === CanvasNodeType.Image && Boolean(node.metadata?.content);
    const isEditingExistingContent = hasTextContent || hasImageContent;
    const [prompt, setPrompt] = useState(node.metadata?.composerContent ?? node.metadata?.prompt ?? "");
    const [expanded, setExpanded] = useState(false);
    const [previousPrompt, setPreviousPrompt] = useState<string | null>(null);

    // Restore prompts only when switching nodes; preserve the current input after generation on the same node.
    useEffect(() => {
        setPrompt(node.metadata?.composerContent ?? node.metadata?.prompt ?? "");
        setPreviousPrompt(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [node.id]);

    const updatePrompt = (value: string) => {
        setPrompt(value);
        if (isEditingExistingContent) onConfigChange(node.id, { composerContent: value });
        else onPromptChange(node.id, value);
    };

    const submit = () => {
        const text = prompt.trim();
        if (!text || isRunning) return;
        onGenerate(node.id, mode, text);
    };

    const openExpandedEditor = () => {
        setExpanded(true);
    };

    const activeReferences = mentionReferences.filter((reference) => reference.active);

    return (
        <div
            data-canvas-no-zoom
            className="group/node-prompt-panel relative rounded-[8px] border p-3 shadow-xl backdrop-blur-2xl transition-all duration-200 ease-out animate-in fade-in-0 zoom-in-[0.98] focus-within:shadow-2xl"
            style={{
                background: isDark ? "rgba(24, 23, 21, 0.88)" : "rgba(255, 255, 255, 0.88)",
                borderColor: isDark ? "rgba(255, 255, 255, 0.10)" : "rgba(0, 0, 0, 0.08)",
                boxShadow: isDark
                    ? "0 4px 6px -1px rgba(0, 0, 0, 0.3), 0 16px 36px -4px rgba(0, 0, 0, 0.5), inset 0 1px 0 0 rgba(255, 255, 255, 0.05)"
                    : "0 4px 6px -1px rgba(0, 0, 0, 0.03), 0 12px 28px -4px rgba(28, 25, 23, 0.08), inset 0 1px 0 0 rgba(255, 255, 255, 0.85)",
                color: theme.node.text,
            }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
        >
            {activeReferences.length ? (
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    {activeReferences.map((reference) => (
                        <span
                            key={reference.id}
                            className="inline-flex max-w-44 items-center gap-1.5 rounded-[6px] border px-2 py-0.5 text-xs font-medium transition-all"
                            style={{
                                background: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(0, 0, 0, 0.04)",
                                borderColor: isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.06)",
                                color: theme.node.text,
                            }}
                            title={reference.title}
                        >
                            {reference.kind === "image" && reference.previewUrl ? (
                                <img src={reference.previewUrl} alt="" className="size-4 rounded-[3px] object-cover" />
                            ) : null}
                            <span className="truncate">{reference.label}</span>
                        </span>
                    ))}
                </div>
            ) : null}
            <CanvasPromptChipInput
                value={prompt}
                references={mentionReferences}
                onChange={updatePrompt}
                onSubmit={submit}
                className="thin-scrollbar min-h-[80px] max-h-[180px] w-full cursor-text resize-none rounded-[6px] px-3 py-2 text-sm leading-6 outline-none transition-colors"
                style={{ background: "transparent", color: theme.node.text }}
                placeholder={t(`canvas.promptPanel.${mode === "image" && hasImageContent ? "editImage" : mode === "text" && hasTextContent ? "editText" : mode}`)}
            />

            <div className="mt-2.5 flex min-w-0 items-center justify-between gap-2 pt-0.5 flex-nowrap">
                <div className="flex min-w-0 items-center gap-1.5 flex-nowrap">
                    <Tooltip title={t("canvas.promptPanel.expandEditor")}>
                        <Button
                            type="text"
                            className="!h-8 !w-8 !min-w-8 shrink-0 !rounded-[6px] !bg-transparent !p-0 opacity-70 transition-opacity hover:opacity-100"
                            style={{ color: theme.node.text }}
                            icon={<Maximize2 className="size-3.5" />}
                            onClick={openExpandedEditor}
                            aria-label={t("canvas.promptPanel.expandEditor")}
                        />
                    </Tooltip>
                    {mode === "image" || mode === "video" ? (
                        <CanvasPromptOptimizerPopover
                            prompt={prompt}
                            modality={mode}
                            iconOnly={true}
                            onApply={(newPrompt) => {
                                setPreviousPrompt(prompt);
                                updatePrompt(newPrompt);
                            }}
                            onAppend={(extraPrompt) => {
                                setPreviousPrompt(prompt);
                                const updated = prompt.trim() ? `${prompt.trim()}\n${extraPrompt.trim()}` : extraPrompt.trim();
                                updatePrompt(updated);
                            }}
                            onUndo={() => {
                                if (previousPrompt !== null) {
                                    updatePrompt(previousPrompt);
                                    setPreviousPrompt(null);
                                }
                            }}
                            canUndo={previousPrompt !== null}
                            buttonClassName="!h-8 !w-8 !min-w-8 !rounded-[6px] !p-0 !text-xs !font-medium border border-amber-500/25 bg-amber-500/[0.08] hover:bg-amber-500/[0.15] text-amber-700 dark:text-amber-400"
                        />
                    ) : null}
                    <div className="mx-0.5 h-3.5 w-px shrink-0 bg-black/[0.08] dark:bg-white/[0.10]" />
                    {mode === "image" ? (
                        <>
                            <ModelPicker
                                config={config}
                                value={config.model}
                                onChange={(model) => onConfigChange(node.id, { model })}
                                capability="image"
                                compact={true}
                                onMissingConfig={() => openConfigDialog(true)}
                                className="!h-8 !max-w-[150px] !rounded-[6px] !border-black/[0.08] text-xs hover:bg-black/[0.03] dark:!border-white/[0.10] dark:hover:bg-white/[0.05]"
                            />
                            <CanvasImageSettingsPopover
                                config={config}
                                placement="topLeft"
                                buttonClassName="!h-8 !max-w-[170px] !justify-start !rounded-[6px] !px-2.5 !text-xs !border !border-black/[0.08] hover:bg-black/[0.03] dark:!border-white/[0.10] dark:hover:bg-white/[0.05]"
                                onConfigChange={(key, value) => onConfigChange(node.id, key === "count" ? { count: Number(value) || 1 } : { [key]: value })}
                                onMissingConfig={() => openConfigDialog(true)}
                                onOpenChange={onImageSettingsOpenChange}
                            />
                        </>
                    ) : mode === "video" ? (
                        <>
                            <ModelPicker
                                config={config}
                                value={config.model}
                                onChange={(model) => onConfigChange(node.id, { model })}
                                capability="video"
                                compact={true}
                                onMissingConfig={() => openConfigDialog(true)}
                                className="!h-8 !max-w-[150px] !rounded-[6px] !border-black/[0.08] text-xs hover:bg-black/[0.03] dark:!border-white/[0.10] dark:hover:bg-white/[0.05]"
                            />
                            <CanvasVideoSettingsPopover
                                config={config}
                                buttonClassName="!h-8 !max-w-[170px] !justify-start !rounded-[6px] !px-2.5 !text-xs !border !border-black/[0.08] hover:bg-black/[0.03] dark:!border-white/[0.10] dark:hover:bg-white/[0.05]"
                                onConfigChange={(key, value) => onConfigChange(node.id, videoConfigPatch(key, value))}
                            />
                        </>
                    ) : mode === "audio" ? (
                        <>
                            <ModelPicker
                                config={config}
                                value={config.model}
                                onChange={(model) => onConfigChange(node.id, { model })}
                                capability="audio"
                                compact={true}
                                onMissingConfig={() => openConfigDialog(true)}
                                className="!h-8 !max-w-[150px] !rounded-[6px] !border-black/[0.08] text-xs hover:bg-black/[0.03] dark:!border-white/[0.10] dark:hover:bg-white/[0.05]"
                            />
                            <CanvasAudioSettingsPopover
                                config={config}
                                buttonClassName="!h-8 !max-w-[170px] !justify-start !rounded-[6px] !px-2.5 !text-xs !border !border-black/[0.08] hover:bg-black/[0.03] dark:!border-white/[0.10] dark:hover:bg-white/[0.05]"
                                onConfigChange={(key, value) => onConfigChange(node.id, audioConfigPatch(key, value))}
                            />
                        </>
                    ) : (
                        <>
                            <ModelPicker
                                config={config}
                                value={config.model}
                                onChange={(model) => onConfigChange(node.id, { model })}
                                capability="text"
                                compact={true}
                                onMissingConfig={() => openConfigDialog(true)}
                                className="!h-8 !max-w-[150px] !rounded-[6px] !border-black/[0.08] text-xs hover:bg-black/[0.03] dark:!border-white/[0.10] dark:hover:bg-white/[0.05]"
                            />
                            <CanvasTextSettingsPopover
                                config={config}
                                count={node.metadata?.textCount || 1}
                                buttonClassName="!h-8 !max-w-[170px] !justify-start !rounded-[6px] !px-2.5 !text-xs !border !border-black/[0.08] hover:bg-black/[0.03] dark:!border-white/[0.10] dark:hover:bg-white/[0.05]"
                                onConfigChange={(_, value) => onConfigChange(node.id, { reasoningEffort: value })}
                                onCountChange={(textCount) => onConfigChange(node.id, { textCount })}
                            />
                        </>
                    )}
                </div>
                <Tooltip title={t(isRunning ? "canvas.promptPanel.stopGeneration" : "canvas.promptPanel.generate")}>
                    <Button
                        type="primary"
                        className="!h-8 !w-8 !min-w-8 shrink-0 !rounded-[6px] !p-0 font-medium transition-all active:scale-95 shadow-xs flex items-center justify-center"
                        danger={isRunning}
                        disabled={!isRunning && !prompt.trim()}
                        onClick={() => (isRunning ? onStop(node.id) : submit())}
                        aria-label={t(isRunning ? "canvas.promptPanel.stopGeneration" : "canvas.promptPanel.generate")}
                    >
                        {isRunning ? (
                            <Square className="size-3.5 fill-current" />
                        ) : (
                            <ArrowUp className="size-4" />
                        )}
                    </Button>
                </Tooltip>
            </div>
            <Modal
                title={t("canvas.promptPanel.editorTitle")}
                open={expanded}
                centered
                width={760}
                footer={null}
                onCancel={() => setExpanded(false)}
                destroyOnHidden
                className="[&_.ant-modal-content]:!rounded-[8px] [&_.ant-modal-content]:!border [&_.ant-modal-content]:!border-black/10 dark:[&_.ant-modal-content]:!border-white/10"
            >
                <div data-canvas-no-zoom className="flex flex-col gap-2 pt-2" onWheelCapture={(event) => event.stopPropagation()}>
                    {mode === "image" || mode === "video" ? (
                        <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: theme.toolbar.border }}>
                            <span className="text-xs font-semibold opacity-70">{t("canvas.promptOptimizer.title")}</span>
                            <CanvasPromptOptimizerPopover
                                prompt={prompt}
                                modality={mode}
                                onApply={(newPrompt) => {
                                    setPreviousPrompt(prompt);
                                    updatePrompt(newPrompt);
                                }}
                                onAppend={(extraPrompt) => {
                                    setPreviousPrompt(prompt);
                                    const updated = prompt.trim() ? `${prompt.trim()}\n${extraPrompt.trim()}` : extraPrompt.trim();
                                    updatePrompt(updated);
                                }}
                                onUndo={() => {
                                    if (previousPrompt !== null) {
                                        updatePrompt(previousPrompt);
                                        setPreviousPrompt(null);
                                    }
                                }}
                                canUndo={previousPrompt !== null}
                                placement="bottomRight"
                                buttonClassName="!h-8 !rounded-[6px] !px-2.5 !text-xs !font-medium border border-amber-500/25 bg-amber-500/[0.08] hover:bg-amber-500/[0.15] text-amber-700 dark:text-amber-400"
                            />
                        </div>
                    ) : null}
                    <CanvasPromptChipInput
                        value={prompt}
                        references={mentionReferences}
                        onChange={updatePrompt}
                        className="thin-scrollbar h-[52dvh] min-h-80 w-full cursor-text overflow-y-auto rounded-[8px] border p-4 text-[15px] leading-6 outline-none"
                        style={{ background: "transparent", borderColor: theme.toolbar.border, color: theme.node.text }}
                        placeholder={t(`canvas.promptPanel.${mode === "image" && hasImageContent ? "editImage" : mode === "text" && hasTextContent ? "editText" : mode}`)}
                    />
                </div>
            </Modal>
        </div>
    );
}

function defaultMode(type: CanvasNodeData["type"]): CanvasNodeGenerationMode {
    return type === CanvasNodeType.Text ? "text" : type === CanvasNodeType.Video ? "video" : type === CanvasNodeType.Audio ? "audio" : "image";
}

function buildNodeConfig(globalConfig: AiConfig, node: CanvasNodeData, mode: CanvasNodeGenerationMode): AiConfig {
    return {
        ...globalConfig,
        model: resolveModelForCapability(globalConfig, node.metadata?.model, mode),
        reasoningEffort: node.metadata?.reasoningEffort || globalConfig.reasoningEffort || defaultConfig.reasoningEffort,
        quality: node.metadata?.quality || globalConfig.quality || defaultConfig.quality,
        size: node.metadata?.size || globalConfig.size || defaultConfig.size,
        background: node.metadata?.background ?? globalConfig.background ?? defaultConfig.background,
        videoSeconds: node.metadata?.seconds || globalConfig.videoSeconds || defaultConfig.videoSeconds,
        vquality: node.metadata?.vquality || globalConfig.vquality || defaultConfig.vquality,
        videoGenerateAudio: node.metadata?.generateAudio || globalConfig.videoGenerateAudio || defaultConfig.videoGenerateAudio,
        videoWatermark: node.metadata?.watermark || globalConfig.videoWatermark || defaultConfig.videoWatermark,
        audioVoice: node.metadata?.audioVoice || globalConfig.audioVoice || defaultConfig.audioVoice,
        audioFormat: node.metadata?.audioFormat || globalConfig.audioFormat || defaultConfig.audioFormat,
        audioSpeed: node.metadata?.audioSpeed || globalConfig.audioSpeed || defaultConfig.audioSpeed,
        audioInstructions: node.metadata?.audioInstructions || globalConfig.audioInstructions || defaultConfig.audioInstructions,
        count: String(node.metadata?.count || (mode === "image" ? globalConfig.canvasImageCount || globalConfig.count : globalConfig.count) || defaultConfig.count),
    };
}

function videoConfigPatch(key: keyof AiConfig, value: string) {
    if (key === "videoSeconds") return { seconds: value };
    if (key === "videoGenerateAudio") return { generateAudio: value };
    if (key === "videoWatermark") return { watermark: value };
    return { [key]: value };
}

function audioConfigPatch(key: CanvasAudioSettingKey, value: string) {
    if (key === "audioVoice") return { audioVoice: value };
    if (key === "audioFormat") return { audioFormat: value };
    if (key === "audioSpeed") return { audioSpeed: value };
    return { audioInstructions: value };
}
