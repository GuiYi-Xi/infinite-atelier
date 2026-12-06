import { useEffect, useMemo, useRef, useState } from "react";
import {
    Clapperboard,
    Group,
    ImageIcon,
    List,
    Music2,
    PenTool,
    Plus,
    Puzzle,
    Settings2,
    Sparkles,
    Type,
    Video,
    X,
} from "lucide-react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { listNodeDefinitions } from "@/lib/canvas/node-registry";
import { cn } from "@/lib/utils";
import { CanvasNodeType, type ConnectionHandle, type Position } from "@/types/canvas";

export type PendingConnectionCreate = {
    connection: ConnectionHandle;
    position: Position;
};

export function ConnectionCreateMenu({
    pending,
    onCreate,
    onClose,
}: {
    pending: PendingConnectionCreate;
    onCreate: (type: CanvasNodeType) => void;
    onClose: () => void;
}) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const { t } = useTranslation();
    return (
        <div
            className="absolute z-[120] w-[300px] rounded-none border p-3 shadow-2xl backdrop-blur"
            data-connection-create-menu
            style={{ left: pending.position.x, top: pending.position.y, background: theme.node.panel, borderColor: theme.node.stroke, color: theme.node.text }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
        >
            <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-sm font-medium" style={{ color: theme.node.muted }}>
                    {t("canvas.createMenu.fromNode")}
                </span>
                <button type="button" className="grid size-7 place-items-center rounded-none text-base opacity-55 transition hover:bg-white/10 hover:opacity-100" onClick={onClose} aria-label={t("canvas.createMenu.close")}>
                    ×
                </button>
            </div>
            <div className="grid gap-1">
                <ConnectionCreateOption theme={theme} icon={<List className="size-5" />} title={t("canvas.createMenu.text")} description={t("canvas.createMenu.textDescription")} onClick={() => onCreate(CanvasNodeType.Text)} />
                <ConnectionCreateOption theme={theme} icon={<ImageIcon className="size-5" />} title={t("canvas.createMenu.image")} onClick={() => onCreate(CanvasNodeType.Image)} />
                <ConnectionCreateOption theme={theme} icon={<PenTool className="size-5" />} title={t("canvas.createMenu.board")} description={t("canvas.createMenu.boardDescription")} onClick={() => onCreate(CanvasNodeType.Board)} />
                <ConnectionCreateOption theme={theme} icon={<Video className="size-5" />} title={t("canvas.createMenu.video")} onClick={() => onCreate(CanvasNodeType.Video)} />
                <ConnectionCreateOption theme={theme} icon={<Music2 className="size-5" />} title={t("canvas.createMenu.audio")} onClick={() => onCreate(CanvasNodeType.Audio)} />
                <ConnectionCreateOption theme={theme} icon={<Settings2 className="size-5" />} title={t("canvas.createMenu.config")} description={t("canvas.createMenu.configDescription")} onClick={() => onCreate(CanvasNodeType.Config)} />
            </div>
        </div>
    );
}

export function ConnectionCreateOption({ theme, icon, title, description, onClick }: { theme: (typeof canvasThemes)[keyof typeof canvasThemes]; icon: React.ReactNode; title: string; description?: string; onClick?: () => void }) {
    return (
        <button
            type="button"
            className="flex h-16 w-full cursor-pointer items-center gap-3 rounded-none px-3 text-left transition"
            style={{ color: theme.node.text }}
            onClick={onClick}
            onMouseEnter={(event) => (event.currentTarget.style.background = theme.node.fill)}
            onMouseLeave={(event) => (event.currentTarget.style.background = "transparent")}
        >
            <span className="grid size-11 shrink-0 place-items-center rounded-none" style={{ background: theme.node.fill, color: theme.node.muted }}>
                {icon}
            </span>
            <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-base font-semibold leading-5">{title}</span>
                {description ? (
                    <span className="mt-1 block truncate text-sm" style={{ color: theme.node.muted }}>
                        {description}
                    </span>
                ) : null}
            </span>
        </button>
    );
}

export type BlockOptionItem = {
    type: string;
    title: string;
    description: string;
    badge: string;
    icon: React.ReactNode;
    color: string;
    iconClasses: string;
};

export function NodeCreateBlockOption({
    theme,
    item,
    onClick,
}: {
    theme: (typeof canvasThemes)[keyof typeof canvasThemes];
    item: BlockOptionItem;
    onClick: () => void;
}) {
    const [hovered, setHovered] = useState(false);

    return (
        <button
            type="button"
            onClick={onClick}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            className={cn(
                "group relative flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border px-3 py-2.5 text-left transition-all duration-150 select-none",
                "hover:scale-[1.01] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
            )}
            style={{
                background: hovered ? theme.node.fill : "transparent",
                borderColor: hovered ? theme.toolbar.border : "transparent",
                color: theme.node.text,
            }}
        >
            {/* Left: Icon block */}
            <div
                className={cn(
                    "grid size-11 shrink-0 place-items-center rounded-xl border transition-all duration-150 group-hover:scale-105 shadow-sm",
                    item.iconClasses
                )}
            >
                {item.icon}
            </div>

            {/* Middle: Title & description block */}
            <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold tracking-tight">
                        {item.title}
                    </span>
                    <span className="rounded px-1.5 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider opacity-60 bg-black/5 dark:bg-white/10">
                        {item.badge}
                    </span>
                </div>
                <p className="mt-0.5 truncate text-xs opacity-65 leading-normal" style={{ color: theme.node.muted }}>
                    {item.description}
                </p>
            </div>

            {/* Right: Hover action indicator */}
            <div
                className="flex size-7 shrink-0 items-center justify-center rounded-lg opacity-0 transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 -translate-x-1"
                style={{ background: theme.toolbar.itemHover, color: theme.node.text }}
            >
                <Plus className="size-4" />
            </div>
        </button>
    );
}

export function NodeCreateMenu({
    position,
    onCreate,
    onClose,
}: {
    position?: Position | null;
    onCreate: (type: string) => void;
    onClose: () => void;
}) {
    const colorTheme = useThemeStore((state) => state.theme);
    const theme = canvasThemes[colorTheme];
    const { t } = useTranslation();
    const menuRef = useRef<HTMLDivElement>(null);

    // Close on click outside or on Escape key
    useEffect(() => {
        const handlePointerDown = (event: PointerEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
                onClose();
            }
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                onClose();
            }
        };
        document.addEventListener("pointerdown", handlePointerDown, true);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown, true);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [onClose]);

    const items = useMemo<BlockOptionItem[]>(() => {
        const builtinList: BlockOptionItem[] = [
            {
                type: CanvasNodeType.Image,
                title: t("canvas.createMenu.image"),
                description: t("canvas.createMenu.imageDescription"),
                badge: "IMG",
                icon: <ImageIcon className="size-5" />,
                color: "#10b981",
                iconClasses: "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 border-emerald-500/25",
            },
            {
                type: CanvasNodeType.Board,
                title: t("canvas.createMenu.board"),
                description: t("canvas.createMenu.boardDescription"),
                badge: "DRAW",
                icon: <PenTool className="size-5" />,
                color: "#eab308",
                iconClasses: "bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 border-amber-500/25",
            },
            {
                type: CanvasNodeType.Text,
                title: t("canvas.createMenu.text"),
                description: t("canvas.createMenu.textDescription"),
                badge: "TXT",
                icon: <Type className="size-5" />,
                color: "#3b82f6",
                iconClasses: "bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400 border-blue-500/25",
            },
            {
                type: CanvasNodeType.Video,
                title: t("canvas.createMenu.video"),
                description: t("canvas.createMenu.videoDescription"),
                badge: "VID",
                icon: <Video className="size-5" />,
                color: "#f97316",
                iconClasses: "bg-orange-500/10 text-orange-600 dark:bg-orange-500/20 dark:text-orange-400 border-orange-500/25",
            },
            {
                type: CanvasNodeType.Audio,
                title: t("canvas.createMenu.audio"),
                description: t("canvas.createMenu.audioDescription"),
                badge: "AUD",
                icon: <Music2 className="size-5" />,
                color: "#a855f7",
                iconClasses: "bg-purple-500/10 text-purple-600 dark:bg-purple-500/20 dark:text-purple-400 border-purple-500/25",
            },
            {
                type: CanvasNodeType.Config,
                title: t("canvas.createMenu.config"),
                description: t("canvas.createMenu.configDescription"),
                badge: "CFG",
                icon: <Settings2 className="size-5" />,
                color: "#0ea5e9",
                iconClasses: "bg-sky-500/10 text-sky-600 dark:bg-sky-500/20 dark:text-sky-400 border-sky-500/25",
            },
            {
                type: CanvasNodeType.Group,
                title: t("canvas.createMenu.group"),
                description: t("canvas.createMenu.groupDescription"),
                badge: "GRP",
                icon: <Group className="size-5" />,
                color: "#64748b",
                iconClasses: "bg-slate-500/10 text-slate-600 dark:bg-slate-500/20 dark:text-slate-300 border-slate-500/25",
            },
            {
                type: CanvasNodeType.Director,
                title: t("canvas.createMenu.director"),
                description: t("canvas.createMenu.directorDescription"),
                badge: "3D",
                icon: <Clapperboard className="size-5" />,
                color: "#14b8a6",
                iconClasses: "bg-teal-500/10 text-teal-600 dark:bg-teal-500/20 dark:text-teal-400 border-teal-500/25",
            },
        ];

        const registeredPlugins = listNodeDefinitions().filter(
            (def) => def.showInCreateMenu !== false && !Object.values(CanvasNodeType).includes(def.type as CanvasNodeType)
        );

        const pluginItems: BlockOptionItem[] = registeredPlugins.map((def) => ({
            type: def.type,
            title: def.title,
            description: def.description || t("canvas.createMenu.pluginDescription"),
            badge: "EXT",
            icon: def.icon || <Puzzle className="size-5" />,
            color: def.minimapColor || "#8b5cf6",
            iconClasses: "bg-violet-500/10 text-violet-600 dark:bg-violet-500/20 dark:text-violet-400 border-violet-500/25",
        }));

        return [...builtinList, ...pluginItems];
    }, [t]);

    return (
        <motion.div
            ref={menuRef}
            initial={{ opacity: 0, x: -32, y: "-50%", scale: 0.95 }}
            animate={{ opacity: 1, x: 0, y: "-50%", scale: 1 }}
            exit={{ opacity: 0, x: -24, y: "-50%", scale: 0.95 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="absolute left-6 top-1/2 z-50 flex w-[352px] max-h-[min(88vh,720px)] flex-col rounded-[24px] border backdrop-blur-2xl"
            data-canvas-no-zoom
            style={{
                background: theme.toolbar.panel,
                borderColor: theme.toolbar.border,
                color: theme.node.text,
                boxShadow:
                    colorTheme === "dark"
                        ? "0 24px 60px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.08)"
                        : "0 20px 50px rgba(28, 25, 23, 0.15), 0 0 0 1px rgba(0, 0, 0, 0.06)",
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
        >
            {/* Header */}
            <div className="flex items-center justify-between border-b px-4 py-3.5" style={{ borderColor: theme.toolbar.border }}>
                <div className="flex items-center gap-2.5">
                    <span className="grid size-7 place-items-center rounded-lg bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
                        <Sparkles className="size-4" />
                    </span>
                    <div>
                        <h3 className="text-sm font-semibold leading-none">{t("canvas.createMenu.select")}</h3>
                        <p className="mt-1 text-[11px] opacity-60 leading-none">
                            {t("canvas.createMenu.doubleClickHint")}
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    className="grid size-7 place-items-center rounded-lg opacity-60 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
                    aria-label={t("canvas.createMenu.close")}
                >
                    <X className="size-4" />
                </button>
            </div>

            {/* Block options list */}
            <div className="thin-scrollbar flex-1 overflow-y-auto p-2 space-y-1">
                {items.map((item) => (
                    <NodeCreateBlockOption
                        key={item.type}
                        theme={theme}
                        item={item}
                        onClick={() => onCreate(item.type)}
                    />
                ))}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t px-4 py-2.5 text-[11px] opacity-50" style={{ borderColor: theme.toolbar.border }}>
                <span>{t("canvas.createMenu.keyboardHint")}</span>
                <kbd className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[10px] dark:bg-white/10">ESC</kbd>
            </div>
        </motion.div>
    );
}
