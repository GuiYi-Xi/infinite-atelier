import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, LoaderCircle, Sparkles, Undo2, X } from "lucide-react";
import { Button, Input, message, Tooltip } from "antd";
import { useTranslation } from "react-i18next";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { useEffectiveConfig } from "@/stores/use-config-store";
import {
    optimizePrompt,
    IMAGE_OPTIMIZER_PRESETS,
    VIDEO_OPTIMIZER_PRESETS,
    type PromptOptimizerLanguage,
    type PromptOptimizerModality,
} from "@/services/prompt-optimizer";

type CanvasPromptOptimizerPopoverProps = {
    prompt: string;
    modality: PromptOptimizerModality;
    onApply: (newPrompt: string) => void;
    onAppend: (extraPrompt: string) => void;
    onUndo?: () => void;
    canUndo?: boolean;
    buttonClassName?: string;
    iconOnly?: boolean;
    placement?: "topLeft" | "top" | "topRight" | "bottomLeft" | "bottom" | "bottomRight";
};

export function CanvasPromptOptimizerPopover({
    prompt,
    modality,
    onApply,
    onAppend,
    onUndo,
    canUndo,
    buttonClassName,
    iconOnly = false,
    placement = "topLeft",
}: CanvasPromptOptimizerPopoverProps) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const config = useEffectiveConfig();
    const buttonRef = useRef<HTMLSpanElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const abortControllerRef = useRef<AbortController | null>(null);

    const [open, setOpen] = useState(false);
    const [buttonRect, setButtonRect] = useState<DOMRect | null>(null);
    const [isOptimizing, setIsOptimizing] = useState(false);
    const [optimizedText, setOptimizedText] = useState("");
    const [copied, setCopied] = useState(false);
    const [viewMode, setViewMode] = useState<"result" | "diff">("result");

    const presets = modality === "video" ? VIDEO_OPTIMIZER_PRESETS : IMAGE_OPTIMIZER_PRESETS;
    const [selectedPresetKey, setSelectedPresetKey] = useState(presets[0]?.key || "universal");
    const [language, setLanguage] = useState<PromptOptimizerLanguage>("en");
    const [customInstruction, setCustomInstruction] = useState("");

    // Sync active preset when modality changes
    useEffect(() => {
        const nextPresets = modality === "video" ? VIDEO_OPTIMIZER_PRESETS : IMAGE_OPTIMIZER_PRESETS;
        setSelectedPresetKey(nextPresets[0]?.key || "universal");
    }, [modality]);

    useEffect(() => {
        if (!open) return;
        const syncPosition = () => setButtonRect(buttonRef.current?.getBoundingClientRect() || null);
        const closeOnOutsidePointer = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (buttonRef.current?.contains(target) || panelRef.current?.contains(target)) return;
            setOpen(false);
        };

        syncPosition();
        window.addEventListener("resize", syncPosition);
        window.addEventListener("scroll", syncPosition, true);
        window.addEventListener("pointerdown", closeOnOutsidePointer, true);
        return () => {
            window.removeEventListener("resize", syncPosition);
            window.removeEventListener("scroll", syncPosition, true);
            window.removeEventListener("pointerdown", closeOnOutsidePointer, true);
        };
    }, [open]);

    const activePreset = presets.find((p) => p.key === selectedPresetKey) || presets[0];

    const handleStartOptimize = async () => {
        const base = prompt.trim();
        if (!base) {
            message.warning(t("canvas.promptOptimizer.emptyPrompt"));
            return;
        }

        setIsOptimizing(true);
        setOptimizedText("");
        setViewMode("result");

        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
            const finalOptimized = await optimizePrompt({
                prompt: base,
                modality,
                preset: selectedPresetKey,
                language,
                customInstruction,
                config,
                signal: controller.signal,
                onDelta: (chunk) => setOptimizedText(chunk),
            });
            setOptimizedText(finalOptimized);
        } catch (error) {
            if (error instanceof Error && (error.name === "AbortError" || error.message.includes("canceled"))) {
                return;
            }
            message.error(error instanceof Error ? error.message : t("common.requestFailed"));
        } finally {
            setIsOptimizing(false);
            abortControllerRef.current = null;
        }
    };

    const handleStopOptimize = () => {
        abortControllerRef.current?.abort();
        setIsOptimizing(false);
    };

    const handleCopy = () => {
        if (!optimizedText) return;
        navigator.clipboard.writeText(optimizedText);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
        message.success(t("common.copied"));
    };

    const handleApply = () => {
        if (!optimizedText.trim()) return;
        onApply(optimizedText.trim());
        message.success(t("canvas.promptOptimizer.applySuccess"));
        setOpen(false);
    };

    const handleAppend = () => {
        if (!optimizedText.trim()) return;
        onAppend(optimizedText.trim());
        message.success(t("canvas.promptOptimizer.appendSuccess"));
        setOpen(false);
    };

    const panel =
        open && buttonRect ? (
            <OptimizerPortal
                buttonRect={buttonRect}
                panelRef={panelRef}
                placement={placement}
                theme={theme}
                modality={modality}
                prompt={prompt}
                presets={presets}
                selectedPresetKey={selectedPresetKey}
                onSelectPreset={setSelectedPresetKey}
                activePreset={activePreset}
                language={language}
                onChangeLanguage={setLanguage}
                customInstruction={customInstruction}
                onChangeCustomInstruction={setCustomInstruction}
                isOptimizing={isOptimizing}
                optimizedText={optimizedText}
                onStart={handleStartOptimize}
                onStop={handleStopOptimize}
                onApply={handleApply}
                onAppend={handleAppend}
                onCopy={handleCopy}
                copied={copied}
                viewMode={viewMode}
                onChangeViewMode={setViewMode}
                onClose={() => setOpen(false)}
            />
        ) : null;

    return (
        <>
            <span ref={buttonRef} className="inline-flex items-center gap-1">
                {iconOnly ? (
                    <Tooltip title={t("canvas.promptOptimizer.buttonTooltip")}>
                        <Button
                            size="small"
                            type="text"
                            className={
                                buttonClassName ||
                                "!h-8 !w-8 !min-w-8 !rounded-[6px] !p-0 !text-xs !font-medium transition-all hover:scale-[1.02]"
                            }
                            style={{
                                background: open ? theme.toolbar.activeBg : theme.node.fill,
                                color: open ? theme.toolbar.activeText : theme.node.text,
                                borderColor: theme.toolbar.border,
                            }}
                            icon={<Sparkles className="size-3.5 text-amber-500" />}
                            onClick={() => setOpen((prev) => !prev)}
                            aria-label={t("canvas.promptOptimizer.buttonTooltip")}
                        />
                    </Tooltip>
                ) : (
                    <Button
                        size="small"
                        type="text"
                        className={
                            buttonClassName ||
                            "!h-8 !rounded-[6px] !px-2.5 !text-xs !font-medium transition-all hover:scale-[1.02]"
                        }
                        style={{
                            background: open ? theme.toolbar.activeBg : theme.node.fill,
                            color: open ? theme.toolbar.activeText : theme.node.text,
                            borderColor: theme.toolbar.border,
                        }}
                        icon={<Sparkles className="size-3.5 text-amber-500" />}
                        onClick={() => setOpen((prev) => !prev)}
                        title={t("canvas.promptOptimizer.buttonTooltip")}
                    >
                        <span>{t("canvas.promptOptimizer.button")}</span>
                    </Button>
                )}
                {canUndo && onUndo ? (
                    <Tooltip title={t("canvas.promptOptimizer.undo")}>
                        <Button
                            size="small"
                            type="text"
                            className="!h-8 !w-8 !min-w-8 !rounded-[6px] !p-0"
                            style={{ background: theme.node.fill, color: theme.node.text }}
                            icon={<Undo2 className="size-3.5 opacity-70" />}
                            onClick={() => {
                                onUndo();
                                message.success(t("canvas.promptOptimizer.undoSuccess"));
                            }}
                        />
                    </Tooltip>
                ) : null}
            </span>
            {panel}
        </>
    );
}

type OptimizerPortalProps = {
    buttonRect: DOMRect;
    panelRef: RefObject<HTMLDivElement | null>;
    placement: CanvasPromptOptimizerPopoverProps["placement"];
    theme: (typeof canvasThemes)[keyof typeof canvasThemes];
    modality: PromptOptimizerModality;
    prompt: string;
    presets: typeof IMAGE_OPTIMIZER_PRESETS;
    selectedPresetKey: string;
    onSelectPreset: (key: string) => void;
    activePreset?: (typeof IMAGE_OPTIMIZER_PRESETS)[number];
    language: PromptOptimizerLanguage;
    onChangeLanguage: (lang: PromptOptimizerLanguage) => void;
    customInstruction: string;
    onChangeCustomInstruction: (val: string) => void;
    isOptimizing: boolean;
    optimizedText: string;
    onStart: () => void;
    onStop: () => void;
    onApply: () => void;
    onAppend: () => void;
    onCopy: () => void;
    copied: boolean;
    viewMode: "result" | "diff";
    onChangeViewMode: (mode: "result" | "diff") => void;
    onClose: () => void;
};

function OptimizerPortal(props: OptimizerPortalProps) {
    const {
        buttonRect,
        panelRef,
        placement,
        theme,
        modality,
        prompt,
        presets,
        selectedPresetKey,
        onSelectPreset,
        activePreset,
        language,
        onChangeLanguage,
        customInstruction,
        onChangeCustomInstruction,
        isOptimizing,
        optimizedText,
        onStart,
        onStop,
        onApply,
        onAppend,
        onCopy,
        copied,
        viewMode,
        onChangeViewMode,
        onClose,
    } = props;

    const { t } = useTranslation();
    const width = 440;
    const gap = 8;
    const margin = 12;
    const alignRight = placement?.endsWith("Right");
    const alignCenter = placement === "top" || placement === "bottom";
    const left = alignCenter ? buttonRect.left + buttonRect.width / 2 - width / 2 : alignRight ? buttonRect.right - width : buttonRect.left;
    const topPlacement = placement?.startsWith("top");

    const style = {
        position: "fixed",
        zIndex: 1300,
        width,
        left: Math.max(margin, Math.min(window.innerWidth - width - margin, left)),
        ...(topPlacement
            ? { bottom: window.innerHeight - buttonRect.top + gap, maxHeight: Math.max(340, buttonRect.top - margin * 2) }
            : { top: buttonRect.bottom + gap, maxHeight: Math.max(340, window.innerHeight - buttonRect.bottom - margin * 2) }),
        background: theme.toolbar.panel,
        borderColor: theme.toolbar.border,
        color: theme.node.text,
        borderRadius: 8,
        boxShadow: "0 24px 64px rgba(0, 0, 0, 0.36), 0 4px 16px rgba(0, 0, 0, 0.12)",
    } as const;

    return createPortal(
        <div
            ref={panelRef}
            className="thin-scrollbar flex flex-col gap-3.5 overflow-y-auto rounded-[8px] border p-4 backdrop-blur-2xl animate-in fade-in-0 zoom-in-95 duration-100 select-none"
            style={style}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
        >
            {/* Header */}
            <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: theme.toolbar.border }}>
                <div className="flex items-center gap-2">
                    <div className="flex size-6 items-center justify-center rounded-[6px] bg-amber-500/10 text-amber-500">
                        <Sparkles className="size-3.5" />
                    </div>
                    <span className="text-xs font-semibold" style={{ color: theme.node.text }}>
                        {t("canvas.promptOptimizer.title")}
                    </span>
                    <span
                        className="rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                        style={{
                            background: theme.node.fill,
                            color: theme.node.muted,
                            border: `1px solid ${theme.toolbar.border}`,
                        }}
                    >
                        {modality}
                    </span>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    className="flex size-6 cursor-pointer items-center justify-center rounded-[4px] opacity-60 transition hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5"
                    style={{ color: theme.node.text }}
                    aria-label={t("canvas.promptOptimizer.close")}
                >
                    <X className="size-3.5" />
                </button>
            </div>

            {/* Presets */}
            <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium opacity-65" style={{ color: theme.node.muted }}>
                    <span>{t("canvas.promptOptimizer.preset")}</span>
                </div>
                <div
                    className="grid gap-1.5"
                    style={{ gridTemplateColumns: `repeat(${presets.length}, minmax(0, 1fr))` }}
                >
                    {presets.map((preset) => {
                        const isSelected = preset.key === selectedPresetKey;
                        return (
                            <button
                                key={preset.key}
                                type="button"
                                onClick={() => onSelectPreset(preset.key)}
                                className="cursor-pointer rounded-[6px] py-1.5 px-1 text-center text-xs font-medium transition-all"
                                style={{
                                    background: isSelected ? theme.toolbar.activeBg : theme.node.fill,
                                    color: isSelected ? theme.toolbar.activeText : theme.node.muted,
                                    border: `1px solid ${isSelected ? theme.toolbar.border : "transparent"}`,
                                    boxShadow: isSelected ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
                                }}
                            >
                                {t(preset.labelKey)}
                            </button>
                        );
                    })}
                </div>
                {activePreset ? (
                    <div
                        className="mt-1.5 flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[11px] leading-normal"
                        style={{
                            background: theme.node.fill,
                            border: `1px solid ${theme.toolbar.border}`,
                            color: theme.node.muted,
                        }}
                    >
                        <span className="size-1 rounded-full bg-amber-500 shrink-0" />
                        <span className="truncate">{t(activePreset.descKey)}</span>
                    </div>
                ) : null}
            </div>

            {/* Output Language */}
            <div>
                <div className="mb-1.5 text-[11px] font-medium opacity-65" style={{ color: theme.node.muted }}>
                    {t("canvas.promptOptimizer.language")}
                </div>
                <div
                    className="grid grid-cols-3 gap-1 rounded-[6px] p-1"
                    style={{
                        background: theme.node.fill,
                        border: `1px solid ${theme.toolbar.border}`,
                    }}
                >
                    {[
                        { key: "en", labelKey: "canvas.promptOptimizer.langEn" },
                        { key: "zh", labelKey: "canvas.promptOptimizer.langZh" },
                        { key: "bilingual", labelKey: "canvas.promptOptimizer.langBilingual" },
                    ].map((item) => {
                        const isSelected = language === item.key;
                        return (
                            <button
                                key={item.key}
                                type="button"
                                onClick={() => onChangeLanguage(item.key as PromptOptimizerLanguage)}
                                className="cursor-pointer rounded-[4px] py-1 text-center text-xs font-medium transition-all"
                                style={{
                                    background: isSelected ? theme.toolbar.activeBg : "transparent",
                                    color: isSelected ? theme.toolbar.activeText : theme.node.muted,
                                    boxShadow: isSelected ? "0 1px 2px rgba(0,0,0,0.1)" : "none",
                                }}
                            >
                                {t(item.labelKey)}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Custom Instruction */}
            <div>
                <div className="mb-1.5 text-[11px] font-medium opacity-65" style={{ color: theme.node.muted }}>
                    {t("canvas.promptOptimizer.customInstruction")}
                </div>
                <Input
                    size="small"
                    value={customInstruction}
                    onChange={(e) => onChangeCustomInstruction(e.target.value)}
                    placeholder={t("canvas.promptOptimizer.customPlaceholder")}
                    className="!h-8 !rounded-[6px] !text-xs"
                    style={{
                        background: theme.node.fill,
                        borderColor: theme.toolbar.border,
                        color: theme.node.text,
                    }}
                />
            </div>

            {/* Trigger Button */}
            <div>
                {isOptimizing ? (
                    <Button
                        danger
                        block
                        className="!h-9 !rounded-[6px] !text-xs !font-medium"
                        onClick={onStop}
                        icon={<LoaderCircle className="size-3.5 animate-spin" />}
                    >
                        {t("canvas.promptOptimizer.stop")}
                    </Button>
                ) : (
                    <button
                        type="button"
                        onClick={onStart}
                        className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[6px] h-9 text-xs font-semibold text-white shadow-sm transition-all hover:brightness-110 active:scale-[0.99]"
                        style={{
                            background: "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)",
                        }}
                    >
                        <Sparkles className="size-3.5" />
                        <span>{t("canvas.promptOptimizer.start")}</span>
                    </button>
                )}
            </div>

            {/* Result Area */}
            {optimizedText || isOptimizing ? (
                <div className="flex flex-col gap-2.5 border-t pt-3" style={{ borderColor: theme.toolbar.border }}>
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold" style={{ color: theme.node.text }}>
                                {t("canvas.promptOptimizer.optimized")}
                            </span>
                            <div
                                className="inline-flex rounded-[4px] p-0.5"
                                style={{ background: theme.node.fill, border: `1px solid ${theme.toolbar.border}` }}
                            >
                                <button
                                    type="button"
                                    onClick={() => onChangeViewMode("result")}
                                    className="cursor-pointer rounded-[3px] px-2 py-0.5 text-[10px] font-medium transition-all"
                                    style={{
                                        background: viewMode === "result" ? theme.toolbar.activeBg : "transparent",
                                        color: viewMode === "result" ? theme.toolbar.activeText : theme.node.muted,
                                    }}
                                >
                                    {t("canvas.promptOptimizer.optimized")}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onChangeViewMode("diff")}
                                    className="cursor-pointer rounded-[3px] px-2 py-0.5 text-[10px] font-medium transition-all"
                                    style={{
                                        background: viewMode === "diff" ? theme.toolbar.activeBg : "transparent",
                                        color: viewMode === "diff" ? theme.toolbar.activeText : theme.node.muted,
                                    }}
                                >
                                    {t("canvas.promptOptimizer.diff")}
                                </button>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onCopy}
                            className="flex cursor-pointer items-center gap-1 rounded-[4px] px-2 py-1 text-xs opacity-70 transition hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5"
                            style={{ color: theme.node.text }}
                        >
                            {copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                            <span className="text-[11px]">{copied ? t("common.copied") : t("common.copy")}</span>
                        </button>
                    </div>

                    {viewMode === "result" ? (
                        <div
                            className="thin-scrollbar max-h-48 min-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-[6px] border p-3 font-mono text-xs leading-relaxed select-text"
                            style={{
                                background: theme.node.fill,
                                borderColor: theme.toolbar.border,
                                color: theme.node.text,
                            }}
                        >
                            {optimizedText}
                            {isOptimizing ? (
                                <span className="ml-1 inline-block h-3.5 w-1.5 animate-pulse bg-amber-500 align-middle" />
                            ) : null}
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 gap-2">
                            <div className="flex flex-col gap-1">
                                <span className="text-[10px] font-medium tracking-wide opacity-60" style={{ color: theme.node.muted }}>
                                    {t("canvas.promptOptimizer.original")}
                                </span>
                                <div
                                    className="thin-scrollbar max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-[6px] border p-2 font-mono text-[11px] leading-normal opacity-75 select-text"
                                    style={{ background: theme.node.fill, borderColor: theme.toolbar.border, color: theme.node.text }}
                                >
                                    {prompt}
                                </div>
                            </div>
                            <div className="flex flex-col gap-1">
                                <span className="text-[10px] font-medium tracking-wide text-amber-500">
                                    {t("canvas.promptOptimizer.optimized")}
                                </span>
                                <div
                                    className="thin-scrollbar max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-[6px] border p-2 font-mono text-[11px] leading-normal select-text"
                                    style={{
                                        background: theme.node.fill,
                                        borderColor: theme.toolbar.border,
                                        color: theme.toolbar.activeText,
                                    }}
                                >
                                    {optimizedText}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Action Bar */}
                    <div className="mt-0.5 flex items-center justify-end gap-2">
                        <Button
                            size="small"
                            className="!h-8 !rounded-[6px] !px-3 !text-xs"
                            onClick={onAppend}
                            disabled={!optimizedText.trim() || isOptimizing}
                        >
                            {t("canvas.promptOptimizer.append")}
                        </Button>
                        <Button
                            type="primary"
                            size="small"
                            className="!h-8 !rounded-[6px] !px-3.5 !text-xs !font-medium"
                            onClick={onApply}
                            disabled={!optimizedText.trim() || isOptimizing}
                        >
                            {t("canvas.promptOptimizer.apply")}
                        </Button>
                    </div>
                </div>
            ) : null}
        </div>,
        document.body,
    );
}
