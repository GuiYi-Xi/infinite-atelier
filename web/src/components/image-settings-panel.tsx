import { type ReactNode, useState } from "react";
import { ConfigProvider, Select, Switch } from "antd";
import { useTranslation } from "react-i18next";
import { ArrowLeftRight } from "lucide-react";

import i18n from "@/i18n";
import { type CanvasTheme } from "@/lib/canvas-theme";
import type { AiConfig } from "@/stores/use-config-store";

const qualityOptions = [
    { value: "high", labelKey: "high" },
    { value: "medium", labelKey: "medium" },
    { value: "low", labelKey: "low" },
    { value: "auto", labelKey: "auto" },
];
const DIMENSION_STEP = 16;

export const aspectOptions = [
    { value: "1:1", label: "1:1", width: 1024, height: 1024, icon: "square" },
    { value: "3:2", label: "3:2", width: 1536, height: 1024, icon: "landscape" },
    { value: "2:3", label: "2:3", width: 1024, height: 1536, icon: "portrait" },
    { value: "4:3", label: "4:3", width: 1360, height: 1024, icon: "landscape" },
    { value: "3:4", label: "3:4", width: 1024, height: 1360, icon: "portrait" },
    { value: "16:9", label: "16:9", width: 1824, height: 1024, icon: "landscape" },
    { value: "9:16", label: "9:16", width: 1024, height: 1824, icon: "portrait" },
    { value: "1:1-2k", label: "1:1(2k)", size: "2048x2048", width: 2048, height: 2048, icon: "square" },
    { value: "16:9-2k", label: "16:9(2k)", size: "2048x1152", width: 2048, height: 1152, icon: "landscape" },
    { value: "9:16-2k", label: "9:16(2k)", size: "1152x2048", width: 1152, height: 2048, icon: "portrait" },
    { value: "16:9-4k", label: "16:9(4k)", size: "3840x2160", width: 3840, height: 2160, icon: "landscape" },
    { value: "9:16-4k", label: "9:16(4k)", size: "2160x3840", width: 2160, height: 3840, icon: "portrait" },
    { value: "auto", label: "auto", width: 0, height: 0, icon: "auto" },
];

export const imageQualityOptions = qualityOptions.map((item) => ({
    value: item.value,
    get label() { return i18n.t(`settingsPanels.common.${item.labelKey}`); },
}));
export const imageAspectOptions = aspectOptions.map((item) => ({
    value: item.size || item.value,
    label: item.label,
}));

export type ResolutionLevel = "2k" | "4k" | "1k";

export interface RatioPreset {
    key: string;
    label: string;
    width: number;
    height: number;
    sizes: Record<ResolutionLevel, string>;
}

export const ratioPresets: RatioPreset[] = [
    {
        key: "16:9",
        label: "16:9",
        width: 16,
        height: 9,
        sizes: {
            "2k": "2048x1152",
            "4k": "3840x2160",
            "1k": "1824x1024",
        },
    },
    {
        key: "9:16",
        label: "9:16",
        width: 9,
        height: 16,
        sizes: {
            "2k": "1152x2048",
            "4k": "2160x3840",
            "1k": "1024x1824",
        },
    },
    {
        key: "1:1",
        label: "1:1",
        width: 1,
        height: 1,
        sizes: {
            "2k": "2048x2048",
            "4k": "2880x2880",
            "1k": "1024x1024",
        },
    },
    {
        key: "4:3",
        label: "4:3",
        width: 4,
        height: 3,
        sizes: {
            "2k": "2048x1536",
            "4k": "3264x2448",
            "1k": "1360x1024",
        },
    },
    {
        key: "3:4",
        label: "3:4",
        width: 3,
        height: 4,
        sizes: {
            "2k": "1536x2048",
            "4k": "2448x3264",
            "1k": "1024x1360",
        },
    },
    {
        key: "3:2",
        label: "3:2",
        width: 3,
        height: 2,
        sizes: {
            "2k": "2048x1360",
            "4k": "3504x2336",
            "1k": "1536x1024",
        },
    },
    {
        key: "2:3",
        label: "2:3",
        width: 2,
        height: 3,
        sizes: {
            "2k": "1360x2048",
            "4k": "2336x3504",
            "1k": "1024x1536",
        },
    },
    {
        key: "auto",
        label: "Auto",
        width: 0,
        height: 0,
        sizes: {
            "2k": "auto",
            "4k": "auto",
            "1k": "auto",
        },
    },
];

export function parseSizeToRatioAndLevel(size: string): { ratioKey: string; level: ResolutionLevel } {
    if (!size || size === "auto") return { ratioKey: "auto", level: "2k" };

    // Check exact size matches in presets
    for (const preset of ratioPresets) {
        if (preset.key === "auto") continue;
        for (const lvl of ["2k", "4k", "1k"] as const) {
            if (preset.sizes[lvl] === size) {
                return { ratioKey: preset.key, level: lvl };
            }
        }
    }

    // Check legacy values like "16:9-2k", "16:9-4k", "16:9"
    if (size.endsWith("-2k")) {
        const ratio = size.replace("-2k", "");
        if (ratioPresets.some((p) => p.key === ratio)) return { ratioKey: ratio, level: "2k" };
    }
    if (size.endsWith("-4k")) {
        const ratio = size.replace("-4k", "");
        if (ratioPresets.some((p) => p.key === ratio)) return { ratioKey: ratio, level: "4k" };
    }
    if (ratioPresets.some((p) => p.key === size)) {
        return { ratioKey: size, level: "1k" };
    }

    // If matches WxH format, calculate nearest ratio
    const match = size.match(/^(\d+)x(\d+)$/);
    if (match) {
        const w = Number(match[1]);
        const h = Number(match[2]);
        const targetRatio = w / Math.max(1, h);
        let bestPreset = ratioPresets[0];
        let minDiff = Infinity;
        for (const preset of ratioPresets) {
            if (preset.key === "auto") continue;
            const r = preset.width / preset.height;
            const diff = Math.abs(r - targetRatio);
            if (diff < minDiff) {
                minDiff = diff;
                bestPreset = preset;
            }
        }
        const level: ResolutionLevel = Math.max(w, h) >= 2800 ? "4k" : Math.max(w, h) >= 1900 ? "2k" : "1k";
        if (minDiff < 0.05) {
            return { ratioKey: bestPreset.key, level };
        }
    }

    return { ratioKey: "custom", level: "2k" };
}

type ImageSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: "quality" | "size" | "count" | "background", value: string) => void;
    theme: CanvasTheme;
    showTitle?: boolean;
    className?: string;
    maxCount?: number;
    quickCount?: number;
};

export function ImageSettingsPanel({
    config,
    onConfigChange,
    theme,
    showTitle = true,
    className = "w-[320px] space-y-3 rounded-2xl px-1 py-0.5",
    maxCount = 15,
}: ImageSettingsPanelProps) {
    const { t } = useTranslation();
    const [snapDimensionToStep, setSnapDimensionToStep] = useState(true);

    const quality = config.quality || "high";
    const count = Math.max(1, Math.min(maxCount, Math.floor(Math.abs(Number(config.count)) || 2)));
    const activeSize = config.size || "2048x1152";
    const transparentBackground = config.background === "transparent";

    const { ratioKey: activeRatioKey, level: activeResolutionLevel } = parseSizeToRatioAndLevel(activeSize);
    const selectedAspect = aspectOptions.find(
        (item) => (item.size || item.value) === activeSize || item.value === activeSize
    );
    const dimensions = readSizeDimensions(activeSize, selectedAspect || aspectOptions[8]);

    const handleSelectRatio = (key: string) => {
        if (key === "auto") {
            onConfigChange("size", "auto");
            return;
        }
        const preset = ratioPresets.find((p) => p.key === key);
        if (preset) {
            onConfigChange("size", preset.sizes[activeResolutionLevel]);
        }
    };

    const handleSelectResolution = (level: ResolutionLevel) => {
        if (activeRatioKey === "auto") return;
        const currentPreset = ratioPresets.find((p) => p.key === activeRatioKey) || ratioPresets[0];
        onConfigChange("size", currentPreset.sizes[level]);
    };

    const updateDimension = (key: "width" | "height", value: number | null) => {
        const next = Math.max(1, Math.floor(value || dimensions[key] || 1024));
        const width = key === "width" ? next : dimensions.width;
        const height = key === "height" ? next : dimensions.height;
        onConfigChange("size", `${alignDimension(width, snapDimensionToStep)}x${alignDimension(height, snapDimensionToStep)}`);
    };

    const swapDimensions = () => {
        if (activeSize === "auto") return;
        onConfigChange("size", `${dimensions.height}x${dimensions.width}`);
    };

    return (
        <ImageSettingsTheme theme={theme}>
            <div
                className={className}
                style={{ color: theme.node.text }}
                onMouseDown={(event) => {
                    event.stopPropagation();
                    if (event.target instanceof HTMLInputElement) return;
                    if (document.activeElement instanceof HTMLInputElement && event.currentTarget.contains(document.activeElement)) document.activeElement.blur();
                }}
            >
                {showTitle ? <div className="text-base font-semibold">{t("settingsPanels.image.title")}</div> : null}

                {/* 1. 质量 */}
                <div className="space-y-1.5">
                    <SettingTitle color={theme.node.muted}>{t("settingsPanels.image.quality")}</SettingTitle>
                    <div
                        className="grid grid-cols-4 gap-1 rounded-xl p-1 border"
                        style={{ background: theme.node.fill, borderColor: theme.node.stroke }}
                    >
                        {qualityOptions.map((item) => {
                            const isSelected = quality === item.value;
                            return (
                                <button
                                    key={item.value}
                                    type="button"
                                    className="h-7.5 rounded-lg text-xs transition cursor-pointer"
                                    style={{
                                        background: isSelected ? theme.toolbar.panel : "transparent",
                                        color: isSelected ? theme.node.text : theme.node.muted,
                                        boxShadow: isSelected ? "0 1px 3px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0, 0, 0, 0.04)" : "none",
                                        fontWeight: isSelected ? 600 : 400,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => onConfigChange("quality", item.value)}
                                >
                                    {t(`settingsPanels.common.${item.labelKey}`)}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* 2. 宽高比与尺寸（线条绘制矩形框直观选择） */}
                <div className="space-y-2">
                    <div className="flex items-center justify-between">
                        <SettingTitle color={theme.node.muted}>
                            {t("settingsPanels.image.aspectRatioAndSize")}
                        </SettingTitle>
                        <div className="flex items-center gap-1.5">
                            <span className="text-xs select-none" style={{ color: theme.node.muted }}>
                                {t("settingsPanels.image.align16")}
                            </span>
                            <span title={t("settingsPanels.image.align16Hint")} onMouseDown={(event) => event.stopPropagation()}>
                                <Switch size="small" checked={snapDimensionToStep} onChange={setSnapDimensionToStep} />
                            </span>
                        </div>
                    </div>

                    {/* 线条线框比例按钮网格 */}
                    <div className="grid grid-cols-4 gap-1.5">
                        {ratioPresets.map((preset) => {
                            const isSelected = activeRatioKey === preset.key;
                            return (
                                <button
                                    key={preset.key}
                                    type="button"
                                    className="flex h-[48px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border transition hover:opacity-85"
                                    style={{
                                        borderColor: isSelected ? theme.node.activeStroke : theme.node.stroke,
                                        background: isSelected ? theme.node.fill : "transparent",
                                        color: isSelected ? theme.node.text : theme.node.muted,
                                        boxShadow: isSelected ? "0 1px 3px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0, 0, 0, 0.04)" : "none",
                                        fontWeight: isSelected ? 600 : 400,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => handleSelectRatio(preset.key)}
                                >
                                    <RatioLineIcon
                                        width={preset.width}
                                        height={preset.height}
                                        isAuto={preset.key === "auto"}
                                        active={isSelected}
                                        theme={theme}
                                    />
                                    <span className="text-[11px] leading-none select-none">{preset.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    {/* 清晰度分段选择 (2K 超清 / 4K 极清 / 1K 标准) */}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-xs font-medium select-none" style={{ color: theme.node.muted }}>
                            {t("settingsPanels.image.resolution")}
                        </span>
                        <div
                            className="grid grid-cols-3 gap-1 rounded-lg p-0.5 border"
                            style={{ background: theme.node.fill, borderColor: theme.node.stroke }}
                        >
                            {[
                                { key: "2k", label: t("settingsPanels.image.res2k") },
                                { key: "4k", label: t("settingsPanels.image.res4k") },
                                { key: "1k", label: t("settingsPanels.image.res1k") },
                            ].map((lvl) => {
                                const isLvlActive = activeResolutionLevel === lvl.key;
                                return (
                                    <button
                                        key={lvl.key}
                                        type="button"
                                        className="h-6 px-2.5 rounded-md text-[11px] font-medium transition cursor-pointer"
                                        style={{
                                            background: isLvlActive ? theme.toolbar.panel : "transparent",
                                            color: isLvlActive ? theme.node.text : theme.node.muted,
                                            boxShadow: isLvlActive ? "0 1px 2px rgba(0, 0, 0, 0.08)" : "none",
                                            fontWeight: isLvlActive ? 600 : 400,
                                        }}
                                        onMouseDown={(event) => event.stopPropagation()}
                                        onClick={() => handleSelectResolution(lvl.key as ResolutionLevel)}
                                    >
                                        {lvl.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* 宽高像素输入与互换 */}
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 pt-0.5">
                        <DimensionInput
                            prefix="W"
                            value={dimensions.width}
                            disabled={activeSize === "auto"}
                            theme={theme}
                            alignToStep={snapDimensionToStep}
                            onChange={(value) => updateDimension("width", value)}
                        />
                        <button
                            type="button"
                            disabled={activeSize === "auto"}
                            title={t("settingsPanels.image.swapDimensions")}
                            className="grid h-8.5 w-8.5 place-items-center rounded-lg border transition hover:opacity-80 disabled:opacity-30 cursor-pointer"
                            style={{
                                borderColor: theme.node.stroke,
                                color: theme.node.muted,
                                background: theme.node.panel,
                            }}
                            onClick={swapDimensions}
                        >
                            <ArrowLeftRight className="size-3.5" />
                        </button>
                        <DimensionInput
                            prefix="H"
                            value={dimensions.height}
                            disabled={activeSize === "auto"}
                            theme={theme}
                            alignToStep={snapDimensionToStep}
                            onChange={(value) => updateDimension("height", value)}
                        />
                    </div>
                    {(() => {
                        if (activeSize === "auto") return null;
                        const totalPixels = dimensions.width * dimensions.height;
                        if (totalPixels < 655360 || totalPixels > 8294400) {
                            return (
                                <div className="text-[11px] text-red-400 px-0.5 pt-0.5 leading-tight">
                                    {t("api.imagePixelLimit")}
                                </div>
                            );
                        }
                        if (Math.max(dimensions.width, dimensions.height) > 3840) {
                            return (
                                <div className="text-[11px] text-red-400 px-0.5 pt-0.5 leading-tight">
                                    {t("api.imageEdgeLimit")}
                                </div>
                            );
                        }
                        return null;
                    })()}
                </div>

                {/* 3. 透明背景 */}
                <div
                    className="flex items-center justify-between rounded-xl border px-3 py-2"
                    style={{ background: theme.node.fill, borderColor: theme.node.stroke }}
                >
                    <div className="space-y-0.5">
                        <div className="text-xs font-medium" style={{ color: theme.node.text }}>
                            {t("settingsPanels.image.transparent")}
                        </div>
                        <div className="text-[11px]" style={{ color: theme.node.muted }}>
                            {t("settingsPanels.image.transparentHint")}
                        </div>
                    </div>
                    <span onMouseDown={(event) => event.stopPropagation()}>
                        <Switch size="small" checked={transparentBackground} onChange={(checked) => onConfigChange("background", checked ? "transparent" : "")} />
                    </span>
                </div>

                {/* 4. 生成张数 */}
                <div className="space-y-1.5">
                    <SettingTitle color={theme.node.muted}>{t("settingsPanels.image.count")}</SettingTitle>
                    <div className="flex items-center gap-2">
                        <div
                            className="grid flex-1 grid-cols-4 gap-1 rounded-xl p-1 border"
                            style={{ background: theme.node.fill, borderColor: theme.node.stroke }}
                        >
                            {[1, 2, 3, 4].map((num) => {
                                const isSelected = count === num;
                                return (
                                    <button
                                        key={num}
                                        type="button"
                                        className="h-7.5 rounded-lg text-xs transition cursor-pointer"
                                        style={{
                                            background: isSelected ? theme.toolbar.panel : "transparent",
                                            color: isSelected ? theme.node.text : theme.node.muted,
                                            boxShadow: isSelected ? "0 1px 3px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0, 0, 0, 0.04)" : "none",
                                            fontWeight: isSelected ? 600 : 400,
                                        }}
                                        onMouseDown={(event) => event.stopPropagation()}
                                        onClick={() => onConfigChange("count", String(num))}
                                    >
                                        {t("settingsPanels.image.images", { count: num })}
                                    </button>
                                );
                            })}
                        </div>
                        <Select
                            value={count > 4 ? count : undefined}
                            placeholder={count > 4 ? t("settingsPanels.image.images", { count }) : t("settingsPanels.image.more")}
                            className="w-24 !h-9"
                            dropdownStyle={{ zIndex: 1400 }}
                            options={[5, 6, 7, 8, 9, 10, 12, 15].map((n) => ({
                                value: n,
                                label: t("settingsPanels.image.images", { count: n }),
                            }))}
                            onChange={(val) => onConfigChange("count", String(val))}
                        />
                    </div>
                </div>
            </div>
        </ImageSettingsTheme>
    );
}

export function ImageSettingsTheme({ theme, children }: { theme: CanvasTheme; children: ReactNode }) {
    return (
        <ConfigProvider
            theme={{
                token: {
                    colorBgContainer: theme.node.fill,
                    colorBgElevated: theme.toolbar.panel,
                    colorBorder: theme.node.stroke,
                    colorPrimary: theme.node.activeStroke,
                    colorText: theme.node.text,
                    colorTextDescription: theme.node.muted,
                    colorTextPlaceholder: theme.node.placeholder,
                    colorTextLightSolid: theme.node.panel,
                    zIndexPopupBase: 1400,
                },
                components: {
                    Button: {
                        defaultBg: theme.toolbar.panel,
                        defaultBorderColor: theme.node.stroke,
                        defaultColor: theme.node.text,
                    },
                    Select: {
                        colorBgContainer: theme.node.fill,
                        colorBgElevated: theme.toolbar.panel,
                        colorBorder: theme.node.stroke,
                        colorText: theme.node.text,
                        colorTextPlaceholder: theme.node.placeholder,
                        colorTextDescription: theme.node.muted,
                        optionSelectedBg: theme.toolbar.activeBg,
                        optionActiveBg: theme.node.stroke,
                        controlHeight: 36,
                        borderRadius: 8,
                    },
                },
            }}
        >
            {children}
        </ConfigProvider>
    );
}

export function imageQualityLabel(value: string) {
    return (["auto", "high", "medium", "low"].includes(value) ? i18n.t(`settingsPanels.common.${value}`) : value);
}

export function imageSizeLabel(size: string) {
    if (!size || size === "auto") return "auto";
    const found = aspectOptions.find((item) => (item.size || item.value) === size || item.value === size);
    if (found) return found.label;
    for (const preset of ratioPresets) {
        if (preset.sizes["2k"] === size) return `${preset.label}(2k)`;
        if (preset.sizes["4k"] === size) return `${preset.label}(4k)`;
        if (preset.sizes["1k"] === size) return preset.label;
    }
    return size;
}

function RatioLineIcon({
    width,
    height,
    isAuto,
    active,
    theme,
}: {
    width: number;
    height: number;
    isAuto?: boolean;
    active: boolean;
    theme: CanvasTheme;
}) {
    if (isAuto) {
        return (
            <span className="grid h-6 w-8 place-items-center">
                <span
                    className="rounded-[2px] border border-dashed transition-all"
                    style={{
                        width: 17,
                        height: 17,
                        borderColor: active ? theme.node.text : theme.node.muted,
                    }}
                />
            </span>
        );
    }

    const maxW = 26;
    const maxH = 20;
    const r = width / Math.max(1, height);

    let boxW = maxW;
    let boxH = maxH;
    if (r >= 1) {
        boxW = maxW;
        boxH = Math.max(8, Math.round(maxW / r));
    } else {
        boxH = maxH;
        boxW = Math.max(8, Math.round(maxH * r));
    }

    return (
        <span className="grid h-6 w-8 place-items-center">
            <span
                className="rounded-[2px] transition-all"
                style={{
                    width: boxW,
                    height: boxH,
                    border: `1.5px solid ${active ? theme.node.text : theme.node.muted}`,
                    background: active ? (theme.toolbar.activeBg || "rgba(255, 255, 255, 0.12)") : "transparent",
                }}
            />
        </span>
    );
}

function DimensionInput({
    prefix,
    value,
    disabled,
    theme,
    alignToStep,
    onChange,
}: {
    prefix: string;
    value: number;
    disabled: boolean;
    theme: CanvasTheme;
    alignToStep: boolean;
    onChange: (value: number | null) => void;
}) {
    const commit = (input: HTMLInputElement) => {
        const next = alignDimension(Math.max(1, Math.floor(Number(input.value) || value || 1024)), alignToStep);
        input.value = String(next);
        onChange(next);
    };

    return (
        <label
            className="flex h-8.5 overflow-hidden rounded-lg border text-xs transition"
            style={{
                background: theme.node.fill,
                borderColor: theme.node.stroke,
                color: theme.node.text,
                opacity: disabled ? 0.5 : 1,
            }}
        >
            <span
                className="grid w-7 place-items-center font-semibold select-none text-[11px]"
                style={{
                    color: theme.node.muted,
                    borderRight: `1px solid ${theme.node.stroke}`,
                    background: theme.node.panel,
                }}
            >
                {prefix}
            </span>
            <input
                type="number"
                min={1}
                disabled={disabled}
                className="min-w-0 flex-1 bg-transparent px-2 text-center outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none font-mono"
                defaultValue={value || ""}
                key={`${prefix}-${value}`}
                onBlur={(event) => commit(event.currentTarget)}
                onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                }}
                onMouseDown={(event) => event.stopPropagation()}
            />
        </label>
    );
}

function SettingTitle({ children, color }: { children: string; color: string }) {
    return (
        <div className="text-xs font-semibold select-none" style={{ color }}>
            {children}
        </div>
    );
}

function readSizeDimensions(size: string, fallback: { width: number; height: number }) {
    const match = size?.match(/^(\d+)x(\d+)$/);
    return {
        width: match ? Number(match[1]) : fallback.width,
        height: match ? Number(match[2]) : fallback.height,
    };
}

function alignDimension(value: number, enabled: boolean) {
    return enabled ? Math.ceil(value / DIMENSION_STEP) * DIMENSION_STEP : value;
}
