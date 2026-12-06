import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { App, Button, Popover, Tooltip } from "antd";
import {
    ArrowUpRight,
    Circle,
    Copy,
    Download,
    Eraser,
    GripHorizontal,
    Minus,
    MousePointer2,
    Palette,
    PenTool,
    Redo2,
    Square,
    Trash2,
    Type,
    Undo2,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import type { CanvasTheme } from "@/lib/canvas-theme";
import { cn } from "@/lib/utils";
import type { CanvasNodeData } from "@/types/canvas";

export type BoardTool = "select" | "brush" | "eraser" | "line" | "arrow" | "rect" | "circle" | "text";
export type BoardBgMode = "transparent" | "dark" | "white";

type Props = {
    node: CanvasNodeData;
    theme: CanvasTheme;
    isSelected?: boolean;
    onMouseDown?: (event: React.MouseEvent, nodeId: string) => void;
    onContentChange: (nodeId: string, content: string) => void;
};

const COLOR_SWATCHES = [
    "#ffffff",
    "#9ca3af",
    "#111827",
    "#ef4444",
    "#f97316",
    "#eab308",
    "#22c55e",
    "#3b82f6",
    "#a855f7",
    "#ec4899",
];

const STROKE_WIDTHS = [2, 4, 8, 16];

export function CanvasBoardNodeContent({ node, theme, isSelected, onMouseDown, onContentChange }: Props) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const containerRef = useRef<HTMLDivElement>(null);
    const mainCanvasRef = useRef<HTMLCanvasElement>(null);
    const draftCanvasRef = useRef<HTMLCanvasElement>(null);

    // Drawing settings
    const [tool, setTool] = useState<BoardTool>("brush");
    const [color, setColor] = useState("#ffffff");
    const [strokeWidth, setStrokeWidth] = useState(4);
    const [fillShape, setFillShape] = useState(false);
    const [bgMode, setBgMode] = useState<BoardBgMode>("transparent");
    const [isSpacePressed, setIsSpacePressed] = useState(false);

    // Text tool inline input
    const [textInput, setTextInput] = useState<{ x: number; y: number; text: string } | null>(null);

    // Undo / Redo history
    const historyRef = useRef<ImageData[]>([]);
    const redoRef = useRef<ImageData[]>([]);
    const [canUndo, setCanUndo] = useState(false);
    const [canRedo, setCanRedo] = useState(false);

    // Drawing state
    const isDrawingRef = useRef(false);
    const startPointRef = useRef<{ x: number; y: number } | null>(null);
    const lastPointRef = useRef<{ x: number; y: number } | null>(null);

    // Keyboard shortcuts for quick tool switching & Space drag
    useEffect(() => {
        if (!isSelected) {
            setIsSpacePressed(false);
            return;
        }

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
            if (e.key === "v" || e.key === "V") {
                setTool("select");
            } else if (e.key === "b" || e.key === "B") {
                setTool("brush");
            } else if (e.key === "e" || e.key === "E") {
                setTool("eraser");
            } else if (e.code === "Space" && !e.repeat) {
                setIsSpacePressed(true);
            }
        };

        const handleKeyUp = (e: KeyboardEvent) => {
            if (e.code === "Space") {
                setIsSpacePressed(false);
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("keyup", handleKeyUp);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
        };
    }, [isSelected]);

    // Update history state
    const updateHistoryButtons = useCallback(() => {
        setCanUndo(historyRef.current.length > 0);
        setCanRedo(redoRef.current.length > 0);
    }, []);

    // Save current main canvas state to undo stack
    const saveStateToHistory = useCallback(() => {
        const canvas = mainCanvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        try {
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            historyRef.current.push(imgData);
            if (historyRef.current.length > 30) historyRef.current.shift();
            redoRef.current = [];
            updateHistoryButtons();
        } catch {
            // ignore if tainted
        }
    }, [updateHistoryButtons]);

    // Commit drawing to node content metadata
    const commitToNodeContent = useCallback(() => {
        const canvas = mainCanvasRef.current;
        if (!canvas) return;
        try {
            const dataUrl = canvas.toDataURL("image/png");
            onContentChange(node.id, dataUrl);
        } catch {
            // ignore
        }
    }, [node.id, onContentChange]);

    // Initialize and resize canvas
    useEffect(() => {
        const container = containerRef.current;
        const mainCanvas = mainCanvasRef.current;
        const draftCanvas = draftCanvasRef.current;
        if (!container || !mainCanvas || !draftCanvas) return;

        const rect = container.getBoundingClientRect();
        const width = Math.max(100, Math.round(rect.width));
        // Deduct top bar height (28px) so canvas fits drawing area perfectly
        const height = Math.max(100, Math.round(rect.height - 28));
        const dpr = Math.max(1, window.devicePixelRatio || 1);

        // Keep existing drawing before resize
        let previousData: ImageData | null = null;
        if (mainCanvas.width > 0 && mainCanvas.height > 0) {
            const prevCtx = mainCanvas.getContext("2d", { willReadFrequently: true });
            if (prevCtx) {
                try {
                    previousData = prevCtx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
                } catch {
                    // ignore
                }
            }
        }

        mainCanvas.width = width * dpr;
        mainCanvas.height = height * dpr;
        draftCanvas.width = width * dpr;
        draftCanvas.height = height * dpr;

        const mainCtx = mainCanvas.getContext("2d", { willReadFrequently: true });
        const draftCtx = draftCanvas.getContext("2d");
        if (mainCtx) {
            mainCtx.scale(dpr, dpr);
            if (previousData) {
                // Restore previous data onto resized canvas
                const tempCanvas = document.createElement("canvas");
                tempCanvas.width = previousData.width;
                tempCanvas.height = previousData.height;
                tempCanvas.getContext("2d")?.putImageData(previousData, 0, 0);
                mainCtx.drawImage(tempCanvas, 0, 0, previousData.width / dpr, previousData.height / dpr);
            } else if (node.metadata?.content) {
                // Restore from saved metadata
                const img = new Image();
                img.onload = () => {
                    mainCtx.drawImage(img, 0, 0, width, height);
                };
                img.src = node.metadata.content;
            }
        }
        if (draftCtx) {
            draftCtx.scale(dpr, dpr);
        }
    }, [node.width, node.height]);

    // Undo action
    const handleUndo = useCallback(() => {
        const mainCanvas = mainCanvasRef.current;
        if (!mainCanvas || historyRef.current.length === 0) return;
        const ctx = mainCanvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;

        try {
            const currentImg = ctx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
            redoRef.current.push(currentImg);

            const prevImg = historyRef.current.pop();
            if (prevImg) {
                ctx.putImageData(prevImg, 0, 0);
                commitToNodeContent();
            }
            updateHistoryButtons();
        } catch {
            // ignore
        }
    }, [commitToNodeContent, updateHistoryButtons]);

    // Redo action
    const handleRedo = useCallback(() => {
        const mainCanvas = mainCanvasRef.current;
        if (!mainCanvas || redoRef.current.length === 0) return;
        const ctx = mainCanvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;

        try {
            const currentImg = ctx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
            historyRef.current.push(currentImg);

            const nextImg = redoRef.current.pop();
            if (nextImg) {
                ctx.putImageData(nextImg, 0, 0);
                commitToNodeContent();
            }
            updateHistoryButtons();
        } catch {
            // ignore
        }
    }, [commitToNodeContent, updateHistoryButtons]);

    // Clear canvas
    const handleClear = useCallback(() => {
        const mainCanvas = mainCanvasRef.current;
        if (!mainCanvas) return;
        saveStateToHistory();
        const ctx = mainCanvas.getContext("2d");
        if (ctx) {
            const dpr = Math.max(1, window.devicePixelRatio || 1);
            ctx.clearRect(0, 0, mainCanvas.width / dpr, mainCanvas.height / dpr);
            commitToNodeContent();
        }
    }, [commitToNodeContent, saveStateToHistory]);

    // Download PNG
    const handleDownload = useCallback(() => {
        const mainCanvas = mainCanvasRef.current;
        if (!mainCanvas) return;
        const link = document.createElement("a");
        link.download = `${node.title || "drawing"}.png`;
        link.href = mainCanvas.toDataURL("image/png");
        link.click();
    }, [node.title]);

    // Copy to clipboard
    const handleCopy = useCallback(async () => {
        const mainCanvas = mainCanvasRef.current;
        if (!mainCanvas) return;
        try {
            mainCanvas.toBlob(async (blob) => {
                if (!blob) return;
                await navigator.clipboard.write([
                    new ClipboardItem({ "image/png": blob }),
                ]);
                message.success(t("canvas.board.copied", "已复制图片到剪贴板"));
            }, "image/png");
        } catch {
            message.error(t("canvas.board.copyFailed", "复制失败"));
        }
    }, [message, t]);

    // Commit inline text to canvas
    const commitText = useCallback(() => {
        if (!textInput || !textInput.text.trim()) {
            setTextInput(null);
            return;
        }
        const mainCanvas = mainCanvasRef.current;
        if (!mainCanvas) return;
        saveStateToHistory();
        const ctx = mainCanvas.getContext("2d");
        if (ctx) {
            ctx.save();
            ctx.fillStyle = color;
            ctx.font = `${Math.max(12, strokeWidth * 4)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
            ctx.textBaseline = "top";
            ctx.fillText(textInput.text, textInput.x, textInput.y);
            ctx.restore();
            commitToNodeContent();
        }
        setTextInput(null);
    }, [color, commitToNodeContent, saveStateToHistory, strokeWidth, textInput]);

    // Get point relative to canvas
    const getPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        return {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
        };
    };

    // Draw shape to a context
    const drawShape = (
        ctx: CanvasRenderingContext2D,
        currentTool: BoardTool,
        start: { x: number; y: number },
        end: { x: number; y: number },
        strokeColor: string,
        lineWidth: number,
        isFilled: boolean,
    ) => {
        ctx.save();
        ctx.strokeStyle = strokeColor;
        ctx.fillStyle = isFilled ? `${strokeColor}44` : "transparent";
        ctx.lineWidth = lineWidth;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        if (currentTool === "line") {
            ctx.beginPath();
            ctx.moveTo(start.x, start.y);
            ctx.lineTo(end.x, end.y);
            ctx.stroke();
        } else if (currentTool === "arrow") {
            const angle = Math.atan2(end.y - start.y, end.x - start.x);
            const headlen = Math.max(12, lineWidth * 3);
            ctx.beginPath();
            ctx.moveTo(start.x, start.y);
            ctx.lineTo(end.x, end.y);
            ctx.stroke();

            // Arrow head
            ctx.beginPath();
            ctx.moveTo(end.x, end.y);
            ctx.lineTo(
                end.x - headlen * Math.cos(angle - Math.PI / 6),
                end.y - headlen * Math.sin(angle - Math.PI / 6),
            );
            ctx.moveTo(end.x, end.y);
            ctx.lineTo(
                end.x - headlen * Math.cos(angle + Math.PI / 6),
                end.y - headlen * Math.sin(angle + Math.PI / 6),
            );
            ctx.stroke();
        } else if (currentTool === "rect") {
            const x = Math.min(start.x, end.x);
            const y = Math.min(start.y, end.y);
            const w = Math.abs(end.x - start.x);
            const h = Math.abs(end.y - start.y);
            if (isFilled) {
                ctx.fillRect(x, y, w, h);
            }
            ctx.strokeRect(x, y, w, h);
        } else if (currentTool === "circle") {
            const rx = Math.abs(end.x - start.x) / 2;
            const ry = Math.abs(end.y - start.y) / 2;
            const cx = Math.min(start.x, end.x) + rx;
            const cy = Math.min(start.y, end.y) + ry;
            ctx.beginPath();
            ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
            if (isFilled) {
                ctx.fill();
            }
            ctx.stroke();
        }
        ctx.restore();
    };

    // Pointer events on canvas
    const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
        // If unselected or in select mode or holding space, do NOT draw; let event bubble to drag/select node!
        if (!isSelected || tool === "select" || isSpacePressed) {
            return;
        }

        e.stopPropagation();
        if (textInput) {
            commitText();
            return;
        }

        const point = getPoint(e);
        if (tool === "text") {
            setTextInput({ x: point.x, y: point.y, text: "" });
            return;
        }

        e.currentTarget.setPointerCapture(e.pointerId);
        isDrawingRef.current = true;
        startPointRef.current = point;
        lastPointRef.current = point;

        saveStateToHistory();

        const mainCanvas = mainCanvasRef.current;
        if (!mainCanvas) return;
        const mainCtx = mainCanvas.getContext("2d");
        if (!mainCtx) return;

        if (tool === "brush" || tool === "eraser") {
            mainCtx.save();
            if (tool === "eraser") {
                mainCtx.globalCompositeOperation = "destination-out";
                mainCtx.lineWidth = strokeWidth * 2.5;
            } else {
                mainCtx.strokeStyle = color;
                mainCtx.lineWidth = strokeWidth;
            }
            mainCtx.lineCap = "round";
            mainCtx.lineJoin = "round";
            mainCtx.beginPath();
            mainCtx.moveTo(point.x, point.y);
            mainCtx.lineTo(point.x, point.y);
            mainCtx.stroke();
            mainCtx.restore();
        }
    };

    const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
        if (!isDrawingRef.current || !startPointRef.current || !lastPointRef.current) return;
        e.stopPropagation();

        const currentPoint = getPoint(e);
        const mainCanvas = mainCanvasRef.current;
        const draftCanvas = draftCanvasRef.current;
        if (!mainCanvas || !draftCanvas) return;

        const mainCtx = mainCanvas.getContext("2d");
        const draftCtx = draftCanvas.getContext("2d");
        if (!mainCtx || !draftCtx) return;

        const dpr = Math.max(1, window.devicePixelRatio || 1);

        if (tool === "brush" || tool === "eraser") {
            mainCtx.save();
            if (tool === "eraser") {
                mainCtx.globalCompositeOperation = "destination-out";
                mainCtx.lineWidth = strokeWidth * 2.5;
            } else {
                mainCtx.strokeStyle = color;
                mainCtx.lineWidth = strokeWidth;
            }
            mainCtx.lineCap = "round";
            mainCtx.lineJoin = "round";
            mainCtx.beginPath();
            mainCtx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
            mainCtx.lineTo(currentPoint.x, currentPoint.y);
            mainCtx.stroke();
            mainCtx.restore();
            lastPointRef.current = currentPoint;
        } else {
            // Shapes preview on draft canvas
            draftCtx.clearRect(0, 0, draftCanvas.width / dpr, draftCanvas.height / dpr);
            drawShape(draftCtx, tool, startPointRef.current, currentPoint, color, strokeWidth, fillShape);
        }
    };

    const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
        if (!isDrawingRef.current) return;
        e.stopPropagation();
        isDrawingRef.current = false;

        try {
            e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
            // ignore
        }

        const mainCanvas = mainCanvasRef.current;
        const draftCanvas = draftCanvasRef.current;
        if (!mainCanvas || !draftCanvas) return;

        const mainCtx = mainCanvas.getContext("2d");
        const draftCtx = draftCanvas.getContext("2d");
        const dpr = Math.max(1, window.devicePixelRatio || 1);

        if (startPointRef.current && (tool === "line" || tool === "arrow" || tool === "rect" || tool === "circle")) {
            const endPoint = getPoint(e);
            if (mainCtx) {
                drawShape(mainCtx, tool, startPointRef.current, endPoint, color, strokeWidth, fillShape);
            }
            if (draftCtx) {
                draftCtx.clearRect(0, 0, draftCanvas.width / dpr, draftCanvas.height / dpr);
            }
        }

        startPointRef.current = null;
        lastPointRef.current = null;
        commitToNodeContent();
    };

    const handlePointerCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
        if (!isDrawingRef.current) return;
        e.stopPropagation();
        isDrawingRef.current = false;
        const draftCanvas = draftCanvasRef.current;
        if (draftCanvas) {
            const dpr = Math.max(1, window.devicePixelRatio || 1);
            const draftCtx = draftCanvas.getContext("2d");
            draftCtx?.clearRect(0, 0, draftCanvas.width / dpr, draftCanvas.height / dpr);
        }
        startPointRef.current = null;
        lastPointRef.current = null;
    };

    const isMoveMode = !isSelected || tool === "select" || isSpacePressed;

    // Background style
    const bgStyle =
        bgMode === "dark"
            ? { backgroundColor: "#18181b" }
            : bgMode === "white"
              ? { backgroundColor: "#ffffff" }
              : {
                    backgroundImage: `linear-gradient(45deg, ${theme.canvas.dot} 25%, transparent 25%), linear-gradient(-45deg, ${theme.canvas.dot} 25%, transparent 25%), linear-gradient(45deg, transparent 75%, ${theme.canvas.dot} 75%), linear-gradient(-45deg, transparent 75%, ${theme.canvas.dot} 75%)`,
                    backgroundSize: "16px 16px",
                    backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
                };

    const cursor = isMoveMode
        ? "grab"
        : tool === "eraser"
          ? "cell"
          : tool === "text"
            ? "text"
            : "crosshair";

    return (
        <div
            ref={containerRef}
            className="relative flex h-full w-full flex-col select-none overflow-hidden"
            style={bgStyle}
            onMouseDown={(e) => {
                // If in move mode or unselected, let event bubble up to CanvasNode onMouseDown to start dragging!
                if (isMoveMode) {
                    return;
                }
                e.stopPropagation();
            }}
        >
            {/* Top Dedicated Drag Handle Bar: Always available to drag and move the node! */}
            <div
                className="relative z-20 flex h-7 w-full shrink-0 items-center justify-between border-b px-2 select-none cursor-grab active:cursor-grabbing backdrop-blur-md transition-colors"
                style={{
                    background: theme.toolbar.panel,
                    borderColor: theme.toolbar.border,
                    color: theme.node.text,
                }}
                onMouseDown={(e) => onMouseDown?.(e, node.id)}
            >
                <div className="flex items-center gap-1.5 text-xs font-medium">
                    <PenTool className="size-3.5 opacity-70" />
                    <span className="truncate">{node.title || t("canvas.nodeTypes.board")}</span>
                </div>
                <div className="flex items-center gap-1 text-[10px] opacity-45">
                    <GripHorizontal className="size-3.5" />
                    <span>{t("canvas.board.dragHint", "按住拖动")}</span>
                </div>
            </div>

            {/* Drawing Area */}
            <div className="relative flex-1 w-full h-[calc(100%-28px)] overflow-hidden">
                {/* Main Canvas Layer */}
                <canvas
                    ref={mainCanvasRef}
                    className={cn(
                        "absolute inset-0 h-full w-full touch-none",
                        isMoveMode ? "pointer-events-none" : "",
                    )}
                    style={{ cursor }}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerCancel}
                />

                {/* Transient Draft Shape Preview Layer */}
                <canvas
                    ref={draftCanvasRef}
                    className="pointer-events-none absolute inset-0 h-full w-full"
                />

                {/* Inline Text Input Overlay */}
                {textInput ? (
                    <div
                        className="absolute z-20"
                        style={{ left: textInput.x, top: textInput.y }}
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                    >
                        <input
                            autoFocus
                            type="text"
                            value={textInput.text}
                            placeholder={t("canvas.board.typeText", "输入文字...")}
                            onChange={(e) => setTextInput({ ...textInput, text: e.target.value })}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") commitText();
                                if (e.key === "Escape") setTextInput(null);
                            }}
                            onBlur={commitText}
                            className="rounded border border-blue-500 bg-black/75 px-2 py-1 text-sm text-white shadow-lg outline-none backdrop-blur"
                            style={{
                                color,
                                fontSize: `${Math.max(12, strokeWidth * 3.5)}px`,
                            }}
                        />
                    </div>
                ) : null}

                {/* Board Floating Controls Header Toolbar (shown when node is hovered or selected) */}
                <div
                    className={cn(
                        "absolute left-2 right-2 top-2 z-10 flex flex-wrap items-center justify-between gap-1 rounded-xl border p-1 shadow-lg backdrop-blur-md transition-all duration-200",
                        isSelected ? "opacity-100" : "opacity-90 hover:opacity-100",
                    )}
                    style={{
                        background: theme.toolbar.panel,
                        borderColor: theme.toolbar.border,
                        color: theme.toolbar.item,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Tools Selection Group */}
                    <div className="flex items-center gap-0.5">
                        {/* Select / Move tool */}
                        <Tooltip title={t("canvas.board.moveTool", "选择与移动 (V)")}>
                            <Button
                                type="text"
                                size="small"
                                className={cn(
                                    "!size-7 !min-w-7 !p-0 transition-colors",
                                    tool === "select" || isSpacePressed ? "!bg-blue-500/20 !text-blue-500 font-semibold" : "opacity-75 hover:opacity-100",
                                )}
                                icon={<MousePointer2 className="size-3.5" />}
                                onClick={() => setTool("select")}
                            />
                        </Tooltip>

                        {/* Brush tool */}
                        <Tooltip title={t("canvas.board.brush", "画笔 (B)")}>
                            <Button
                                type="text"
                                size="small"
                                className={cn(
                                    "!size-7 !min-w-7 !p-0 transition-colors",
                                    tool === "brush" && !isSpacePressed ? "!bg-blue-500/20 !text-blue-500 font-semibold" : "opacity-75 hover:opacity-100",
                                )}
                                icon={<PenTool className="size-3.5" />}
                                onClick={() => setTool("brush")}
                            />
                        </Tooltip>

                        {/* Eraser tool */}
                        <Tooltip title={t("canvas.board.eraser", "橡皮擦 (E)")}>
                            <Button
                                type="text"
                                size="small"
                                className={cn(
                                    "!size-7 !min-w-7 !p-0 transition-colors",
                                    tool === "eraser" && !isSpacePressed ? "!bg-blue-500/20 !text-blue-500 font-semibold" : "opacity-75 hover:opacity-100",
                                )}
                                icon={<Eraser className="size-3.5" />}
                                onClick={() => setTool("eraser")}
                            />
                        </Tooltip>

                        {/* Line tool */}
                        <Tooltip title={t("canvas.board.line", "直线")}>
                            <Button
                                type="text"
                                size="small"
                                className={cn(
                                    "!size-7 !min-w-7 !p-0 transition-colors",
                                    tool === "line" && !isSpacePressed ? "!bg-blue-500/20 !text-blue-500 font-semibold" : "opacity-75 hover:opacity-100",
                                )}
                                icon={<Minus className="size-3.5" />}
                                onClick={() => setTool("line")}
                            />
                        </Tooltip>

                        {/* Arrow tool */}
                        <Tooltip title={t("canvas.board.arrow", "箭头")}>
                            <Button
                                type="text"
                                size="small"
                                className={cn(
                                    "!size-7 !min-w-7 !p-0 transition-colors",
                                    tool === "arrow" && !isSpacePressed ? "!bg-blue-500/20 !text-blue-500 font-semibold" : "opacity-75 hover:opacity-100",
                                )}
                                icon={<ArrowUpRight className="size-3.5" />}
                                onClick={() => setTool("arrow")}
                            />
                        </Tooltip>

                        {/* Rectangle tool */}
                        <Tooltip title={t("canvas.board.rect", "矩形")}>
                            <Button
                                type="text"
                                size="small"
                                className={cn(
                                    "!size-7 !min-w-7 !p-0 transition-colors",
                                    tool === "rect" && !isSpacePressed ? "!bg-blue-500/20 !text-blue-500 font-semibold" : "opacity-75 hover:opacity-100",
                                )}
                                icon={<Square className="size-3.5" />}
                                onClick={() => setTool("rect")}
                            />
                        </Tooltip>

                        {/* Circle tool */}
                        <Tooltip title={t("canvas.board.circle", "圆形")}>
                            <Button
                                type="text"
                                size="small"
                                className={cn(
                                    "!size-7 !min-w-7 !p-0 transition-colors",
                                    tool === "circle" && !isSpacePressed ? "!bg-blue-500/20 !text-blue-500 font-semibold" : "opacity-75 hover:opacity-100",
                                )}
                                icon={<Circle className="size-3.5" />}
                                onClick={() => setTool("circle")}
                            />
                        </Tooltip>

                        {/* Text tool */}
                        <Tooltip title={t("canvas.board.text", "文字")}>
                            <Button
                                type="text"
                                size="small"
                                className={cn(
                                    "!size-7 !min-w-7 !p-0 transition-colors",
                                    tool === "text" && !isSpacePressed ? "!bg-blue-500/20 !text-blue-500 font-semibold" : "opacity-75 hover:opacity-100",
                                )}
                                icon={<Type className="size-3.5" />}
                                onClick={() => setTool("text")}
                            />
                        </Tooltip>
                    </div>

                    {/* Divider */}
                    <div className="h-4 w-px bg-white/10 dark:bg-white/10" />

                    {/* Styling Controls (Colors & Widths) */}
                    <div className="flex items-center gap-1">
                        {/* Color Swatch Popover */}
                        <Popover
                            trigger="click"
                            placement="bottom"
                            overlayClassName="select-none"
                            content={
                                <div className="flex flex-col gap-2 p-1" onPointerDown={(e) => e.stopPropagation()}>
                                    <div className="text-[11px] font-medium opacity-60">{t("canvas.board.color", "画笔颜色")}</div>
                                    <div className="grid grid-cols-5 gap-1.5">
                                        {COLOR_SWATCHES.map((swatch) => (
                                            <button
                                                key={swatch}
                                                type="button"
                                                className={cn(
                                                    "size-6 rounded-full border border-black/20 shadow-sm transition-transform hover:scale-110",
                                                    color === swatch ? "ring-2 ring-blue-500 ring-offset-1" : "",
                                                )}
                                                style={{ backgroundColor: swatch }}
                                                onClick={() => setColor(swatch)}
                                            />
                                        ))}
                                    </div>
                                    <div className="mt-1 flex items-center justify-between gap-2 border-t pt-2 text-xs">
                                        <span className="opacity-60">{t("canvas.board.customColor", "自定义")}</span>
                                        <input
                                            type="color"
                                            value={color}
                                            className="h-6 w-8 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                                            onChange={(e) => setColor(e.target.value)}
                                        />
                                    </div>
                                </div>
                            }
                        >
                            <button
                                type="button"
                                className="flex size-6 items-center justify-center rounded-full border border-white/20 shadow-sm transition-transform hover:scale-105"
                                style={{ backgroundColor: color }}
                                title={t("canvas.board.color", "颜色")}
                            />
                        </Popover>

                        {/* Stroke Width Selector */}
                        <Popover
                            trigger="click"
                            placement="bottom"
                            overlayClassName="select-none"
                            content={
                                <div className="flex flex-col gap-2 p-1" onPointerDown={(e) => e.stopPropagation()}>
                                    <div className="text-[11px] font-medium opacity-60">{t("canvas.board.strokeWidth", "线条粗细")}</div>
                                    <div className="flex items-center gap-2">
                                        {STROKE_WIDTHS.map((width) => (
                                            <button
                                                key={width}
                                                type="button"
                                                className={cn(
                                                    "flex size-7 items-center justify-center rounded-lg border transition-all",
                                                    strokeWidth === width
                                                        ? "border-blue-500 bg-blue-500/15 text-blue-500 font-semibold"
                                                        : "border-transparent opacity-70 hover:opacity-100",
                                                )}
                                                onClick={() => setStrokeWidth(width)}
                                            >
                                                <span
                                                    className="rounded-full bg-current"
                                                    style={{ width: width + 2, height: width + 2 }}
                                                />
                                            </button>
                                        ))}
                                    </div>
                                    {(tool === "rect" || tool === "circle") && (
                                        <div className="mt-1 flex items-center justify-between gap-2 border-t pt-2 text-xs">
                                            <span className="opacity-60">{t("canvas.board.shapeFill", "形状填充")}</span>
                                            <Button
                                                size="small"
                                                type={fillShape ? "primary" : "default"}
                                                className="!h-6 !text-xs !px-2"
                                                onClick={() => setFillShape((v) => !v)}
                                            >
                                                {fillShape ? t("canvas.board.fill", "已填充") : t("canvas.board.outline", "仅描边")}
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            }
                        >
                            <Button
                                type="text"
                                size="small"
                                className="!size-7 !min-w-7 !p-0 text-xs font-semibold opacity-75 hover:opacity-100"
                                title={t("canvas.board.strokeWidth", "粗细")}
                            >
                                {strokeWidth}px
                            </Button>
                        </Popover>
                    </div>

                    {/* Divider */}
                    <div className="h-4 w-px bg-white/10 dark:bg-white/10" />

                    {/* Actions (Undo, Redo, Clear, Export) */}
                    <div className="flex items-center gap-0.5">
                        <Tooltip title={t("canvas.undo", "撤销")}>
                            <Button
                                type="text"
                                size="small"
                                disabled={!canUndo}
                                className="!size-7 !min-w-7 !p-0 opacity-75 hover:opacity-100 disabled:opacity-30"
                                icon={<Undo2 className="size-3.5" />}
                                onClick={handleUndo}
                            />
                        </Tooltip>
                        <Tooltip title={t("canvas.redo", "重做")}>
                            <Button
                                type="text"
                                size="small"
                                disabled={!canRedo}
                                className="!size-7 !min-w-7 !p-0 opacity-75 hover:opacity-100 disabled:opacity-30"
                                icon={<Redo2 className="size-3.5" />}
                                onClick={handleRedo}
                            />
                        </Tooltip>
                        <Tooltip title={t("canvas.board.clear", "清空")}>
                            <Button
                                type="text"
                                size="small"
                                danger
                                className="!size-7 !min-w-7 !p-0 opacity-75 hover:opacity-100"
                                icon={<Trash2 className="size-3.5" />}
                                onClick={handleClear}
                            />
                        </Tooltip>

                        {/* Background Toggle */}
                        <Tooltip title={t("canvas.board.bgToggle", "切换画布底色")}>
                            <Button
                                type="text"
                                size="small"
                                className="!size-7 !min-w-7 !p-0 opacity-75 hover:opacity-100"
                                icon={<Palette className="size-3.5" />}
                                onClick={() => {
                                    setBgMode((curr) =>
                                        curr === "transparent" ? "dark" : curr === "dark" ? "white" : "transparent",
                                    );
                                }}
                            />
                        </Tooltip>

                        {/* Copy to Clipboard */}
                        <Tooltip title={t("canvas.board.copy", "复制图片")}>
                            <Button
                                type="text"
                                size="small"
                                className="!size-7 !min-w-7 !p-0 opacity-75 hover:opacity-100"
                                icon={<Copy className="size-3.5" />}
                                onClick={handleCopy}
                            />
                        </Tooltip>

                        {/* Download PNG */}
                        <Tooltip title={t("canvas.board.download", "下载 PNG")}>
                            <Button
                                type="text"
                                size="small"
                                className="!size-7 !min-w-7 !p-0 opacity-75 hover:opacity-100"
                                icon={<Download className="size-3.5" />}
                                onClick={handleDownload}
                            />
                        </Tooltip>
                    </div>
                </div>
            </div>
        </div>
    );
}
