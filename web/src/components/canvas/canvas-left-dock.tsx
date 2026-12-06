import { useMemo, useState } from "react";
import {
    Clapperboard,
    Group,
    ImageIcon,
    Music2,
    PenTool,
    Puzzle,
    Settings2,
    Type,
    Video,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslation } from "react-i18next";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { listNodeDefinitions } from "@/lib/canvas/node-registry";
import { cn } from "@/lib/utils";
import { CanvasNodeType, type Position } from "@/types/canvas";

export type DockItem = {
    type: string;
    title: string;
    description: string;
    badge: string;
    icon: React.ReactNode;
    group: "create" | "organize" | "plugin";
};

export function CanvasLeftDock({
    onCreate,
    targetPosition,
}: {
    onCreate: (type: string) => void;
    targetPosition?: Position | null;
}) {
    const colorTheme = useThemeStore((state) => state.theme);
    const theme = canvasThemes[colorTheme];
    const { t } = useTranslation();
    const [hoveredType, setHoveredType] = useState<string | null>(null);

    const items = useMemo<DockItem[]>(() => {
        const list: DockItem[] = [
            {
                type: CanvasNodeType.Image,
                title: t("canvas.createMenu.image"),
                description: t("canvas.createMenu.imageDescription"),
                badge: "IMG",
                icon: <ImageIcon className="size-5" />,
                group: "create",
            },
            {
                type: CanvasNodeType.Board,
                title: t("canvas.createMenu.board"),
                description: t("canvas.createMenu.boardDescription"),
                badge: "DRAW",
                icon: <PenTool className="size-5" />,
                group: "create",
            },
            {
                type: CanvasNodeType.Text,
                title: t("canvas.createMenu.text"),
                description: t("canvas.createMenu.textDescription"),
                badge: "TXT",
                icon: <Type className="size-5" />,
                group: "create",
            },
            {
                type: CanvasNodeType.Video,
                title: t("canvas.createMenu.video"),
                description: t("canvas.createMenu.videoDescription"),
                badge: "VID",
                icon: <Video className="size-5" />,
                group: "create",
            },
            {
                type: CanvasNodeType.Audio,
                title: t("canvas.createMenu.audio"),
                description: t("canvas.createMenu.audioDescription"),
                badge: "AUD",
                icon: <Music2 className="size-5" />,
                group: "create",
            },
            {
                type: CanvasNodeType.Config,
                title: t("canvas.createMenu.config"),
                description: t("canvas.createMenu.configDescription"),
                badge: "CFG",
                icon: <Settings2 className="size-5" />,
                group: "create",
            },
            {
                type: CanvasNodeType.Group,
                title: t("canvas.createMenu.group"),
                description: t("canvas.createMenu.groupDescription"),
                badge: "GRP",
                icon: <Group className="size-5" />,
                group: "organize",
            },
            {
                type: CanvasNodeType.Director,
                title: t("canvas.createMenu.director"),
                description: t("canvas.createMenu.directorDescription"),
                badge: "3D",
                icon: <Clapperboard className="size-5" />,
                group: "organize",
            },
        ];

        const registeredPlugins = listNodeDefinitions().filter(
            (def) => def.showInCreateMenu !== false && !Object.values(CanvasNodeType).includes(def.type as CanvasNodeType),
        );

        const pluginItems: DockItem[] = registeredPlugins.map((def) => ({
            type: def.type,
            title: def.title,
            description: def.description || t("canvas.createMenu.pluginDescription"),
            badge: "EXT",
            icon: def.icon || <Puzzle className="size-5" />,
            group: "plugin",
        }));

        return [...list, ...pluginItems];
    }, [t]);

    const creationGroup = items.filter((item) => item.group === "create");
    const organizeGroup = items.filter((item) => item.group === "organize" || item.group === "plugin");

    return (
        <aside
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 z-40 flex flex-col items-center select-none"
            aria-label={t("canvas.createMenu.select")}
        >
            <div
                className={cn(
                    "pointer-events-auto flex flex-col items-center gap-1.5 rounded-[22px] border p-2 backdrop-blur-2xl transition-all duration-300",
                    targetPosition ? "ring-2 ring-blue-500/50" : "",
                )}
                data-canvas-no-zoom
                style={{
                    background: theme.toolbar.panel,
                    borderColor: theme.toolbar.border,
                    color: theme.node.text,
                    boxShadow:
                        colorTheme === "dark"
                            ? "0 18px 45px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.08)"
                            : "0 14px 36px rgba(28,25,23,0.12), 0 0 0 1px rgba(0,0,0,0.04)",
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onWheel={(e) => e.stopPropagation()}
            >
                {/* Generation items */}
                {creationGroup.map((item) => (
                    <DockIconButton
                        key={item.type}
                        item={item}
                        theme={theme}
                        colorTheme={colorTheme}
                        isHovered={hoveredType === item.type}
                        onHover={(type) => setHoveredType(type)}
                        onClick={() => onCreate(item.type)}
                    />
                ))}

                {/* macOS Dock Divider */}
                <div
                    className="my-1 h-px w-6 rounded-full opacity-35"
                    style={{ background: theme.toolbar.border }}
                />

                {/* Organization items */}
                {organizeGroup.map((item) => (
                    <DockIconButton
                        key={item.type}
                        item={item}
                        theme={theme}
                        colorTheme={colorTheme}
                        isHovered={hoveredType === item.type}
                        onHover={(type) => setHoveredType(type)}
                        onClick={() => onCreate(item.type)}
                    />
                ))}
            </div>
        </aside>
    );
}

function DockIconButton({
    item,
    theme,
    colorTheme,
    isHovered,
    onHover,
    onClick,
}: {
    item: DockItem;
    theme: (typeof canvasThemes)[keyof typeof canvasThemes];
    colorTheme: string;
    isHovered: boolean;
    onHover: (type: string | null) => void;
    onClick: () => void;
}) {
    return (
        <div className="relative flex items-center">
            <button
                type="button"
                draggable
                onDragStart={(e) => {
                    e.dataTransfer.setData("application/infinite-canvas-node-type", item.type);
                    e.dataTransfer.effectAllowed = "copy";
                }}
                onClick={onClick}
                onMouseEnter={() => onHover(item.type)}
                onMouseLeave={() => onHover(null)}
                aria-label={item.title}
                className={cn(
                    "group relative grid size-10.5 place-items-center rounded-xl border border-transparent transition-all duration-200",
                    "hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60",
                )}
                style={{
                    transformOrigin: "center left",
                }}
            >
                <div
                    className={cn(
                        "grid size-full place-items-center rounded-xl transition-all duration-200",
                        "text-zinc-400 group-hover:text-zinc-900 dark:text-zinc-400 dark:group-hover:text-white",
                    )}
                    style={{
                        background: isHovered ? theme.toolbar.itemHover : "transparent",
                    }}
                >
                    {item.icon}
                </div>
            </button>

            {/* macOS Floating Tooltip */}
            <AnimatePresence>
                {isHovered ? (
                    <motion.div
                        initial={{ opacity: 0, x: -8, scale: 0.94 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        exit={{ opacity: 0, x: -6, scale: 0.94 }}
                        transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
                        className="pointer-events-none absolute left-full ml-3 top-1/2 -translate-y-1/2 z-50 flex items-center whitespace-nowrap"
                    >
                        {/* Triangle arrow */}
                        <div
                            className="size-2 -mr-1 rotate-45 rounded-xs border-b border-l shadow-sm"
                            style={{
                                background: colorTheme === "dark" ? "#1f1f23" : "#ffffff",
                                borderColor: colorTheme === "dark" ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.08)",
                            }}
                        />

                        {/* Tooltip bubble */}
                        <div
                            className="flex items-center gap-2 rounded-xl border px-3 py-1.5 shadow-xl backdrop-blur-xl"
                            style={{
                                background: colorTheme === "dark" ? "rgba(28,28,32,0.96)" : "rgba(255,255,255,0.96)",
                                borderColor: colorTheme === "dark" ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.08)",
                                color: theme.node.text,
                            }}
                        >
                            <span className="text-xs font-semibold tracking-tight">{item.title}</span>
                            <span className="rounded px-1.5 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider opacity-60 bg-black/5 dark:bg-white/10">
                                {item.badge}
                            </span>
                            <span className="text-[11px] opacity-60 font-normal">
                                {item.description}
                            </span>
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

export function CanvasPlacementIndicator({
    position,
    onCancel,
}: {
    position: Position;
    onCancel: () => void;
}) {
    const { t } = useTranslation();
    return (
        <div
            className="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-2"
            style={{ left: position.x, top: position.y }}
        >
            <div className="relative flex size-12 items-center justify-center">
                <span className="absolute size-12 rounded-full border-2 border-dashed border-blue-500/70 animate-spin" style={{ animationDuration: "12s" }} />
                <span className="absolute size-8 rounded-full border border-blue-500/40 bg-blue-500/10 animate-ping" style={{ animationDuration: "2s" }} />
                <span className="size-2 rounded-full bg-blue-500 shadow-[0_0_8px_#3b82f6]" />
            </div>
            <div className="flex items-center gap-1.5 rounded-full border border-blue-500/30 bg-black/75 px-3 py-1 text-[11px] text-white shadow-lg backdrop-blur">
                <span>{t("canvas.createMenu.doubleClickHint", { defaultValue: "点击左侧 Dock 创建节点" })}</span>
                <button
                    type="button"
                    className="pointer-events-auto ml-1 text-white/50 hover:text-white"
                    onClick={onCancel}
                >
                    ×
                </button>
            </div>
        </div>
    );
}
