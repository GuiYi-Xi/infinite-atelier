import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { THUMB_SIZE, displayPixelsFor, thumbSizeForDisplay } from "@/storage/thumbs";
import { formatBytes } from "@/lib/image-utils";

/**
 * Hidden diagnostic route (no nav entry). Reproduces the numbers from
 * docs/storage-architecture.md in the real browser so memory and write costs can be re-measured
 * on the machine that actually feels slow.
 */

type DecodeSample = { tier: number; width: number; height: number; ms: number; bitmapBytes: number; blobBytes: number };
type SerializeSample = { nodes: number; jsonBytes: number; stringifyMs: number; cloneMs: number };

const TIERS = [THUMB_SIZE.grid, THUMB_SIZE.mid, THUMB_SIZE.preview];
const SERIALIZE_NODE_COUNTS = [100, 300, 500];

function median(values: number[]) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] || 0;
}

async function measureDecode(tier: number, runs = 3): Promise<DecodeSample> {
    if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") {
        return { tier, width: 0, height: 0, ms: 0, bitmapBytes: 0, blobBytes: 0 };
    }
    const width = tier;
    const height = Math.round(tier * 1.5);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) return { tier, width: 0, height: 0, ms: 0, bitmapBytes: 0, blobBytes: 0 };
    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, "#4c1d95");
    gradient.addColorStop(0.5, "#f97316");
    gradient.addColorStop(1, "#0ea5e9");
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
    for (let index = 0; index < 160; index += 1) {
        context.fillStyle = `hsla(${(index * 7) % 360}, 80%, 60%, 0.32)`;
        context.fillRect((index * 37) % width, (index * 53) % height, 14, 14);
    }
    const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.82 });
    const timings: number[] = [];
    let bitmapBytes = 0;
    for (let run = 0; run < runs; run += 1) {
        const start = performance.now();
        const bitmap = await createImageBitmap(blob);
        timings.push(performance.now() - start);
        bitmapBytes = bitmap.width * bitmap.height * 4;
        bitmap.close?.();
    }
    return { tier, width, height, ms: median(timings), bitmapBytes, blobBytes: blob.size };
}

function buildDocument(nodeCount: number) {
    return {
        nodes: Array.from({ length: nodeCount }, (_, index) => ({
            id: `node-${index}`,
            type: "image",
            title: `Node ${index}`,
            position: { x: index * 40, y: index * 30 },
            width: 320,
            height: 480,
            metadata: {
                prompt: "cinematic still, volumetric light, 35mm, shallow depth of field, warm grade".repeat(2),
                model: "gpt-image-2",
                status: "idle",
                storageKey: `cas:${"0".repeat(64)}`,
                images: [{ id: `img-${index}`, storageKey: `cas:${"1".repeat(64)}` }],
            },
        })),
        connections: [],
    };
}

async function measureSerialize(nodeCount: number): Promise<SerializeSample> {
    const doc = buildDocument(nodeCount);
    const stringifyRuns: number[] = [];
    for (let run = 0; run < 5; run += 1) {
        const start = performance.now();
        JSON.stringify(doc);
        stringifyRuns.push(performance.now() - start);
    }
    const cloneRuns: number[] = [];
    for (let run = 0; run < 5; run += 1) {
        const start = performance.now();
        structuredClone(doc);
        cloneRuns.push(performance.now() - start);
    }
    const jsonBytes = new TextEncoder().encode(JSON.stringify(doc)).byteLength;
    return { nodes: nodeCount, jsonBytes, stringifyMs: median(stringifyRuns), cloneMs: median(cloneRuns) };
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
    return (
        <div className="rounded-lg border border-stone-200 p-3 dark:border-stone-800">
            <div className="text-xs text-stone-500">{label}</div>
            <div className="mt-1 font-mono text-sm font-medium text-stone-900 dark:text-stone-100">{value}</div>
            {hint ? <div className="mt-1 text-[11px] leading-relaxed text-stone-400">{hint}</div> : null}
        </div>
    );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
    return (
        <section className="mt-6">
            <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">{title}</h2>
            {description ? <p className="mt-1 text-xs leading-relaxed text-stone-500">{description}</p> : null}
            <div className="mt-3">{children}</div>
        </section>
    );
}

export default function BenchPage() {
    const [decodes, setDecodes] = useState<DecodeSample[]>([]);
    const [serializes, setSerializes] = useState<SerializeSample[]>([]);
    const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
    const [heap, setHeap] = useState<{ used: number; limit: number } | null>(null);
    const [imageCount, setImageCount] = useState(0);
    const [nodeCount, setNodeCount] = useState(200);
    const [nodeWidth, setNodeWidth] = useState(320);
    const [scale, setScale] = useState(0.35);

    useEffect(() => {
        let alive = true;
        void (async () => {
            const results: DecodeSample[] = [];
            for (const tier of TIERS) results.push(await measureDecode(tier));
            if (alive) setDecodes(results);
            const serializeResults: SerializeSample[] = [];
            for (const count of SERIALIZE_NODE_COUNTS) serializeResults.push(await measureSerialize(count));
            if (alive) setSerializes(serializeResults);
        })();
        return () => {
            alive = false;
        };
    }, []);

    useEffect(() => {
        let alive = true;
        const read = async () => {
            if (alive && typeof performance !== "undefined" && "memory" in performance) {
                const memory = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
                if (memory) setHeap({ used: memory.usedJSHeapSize, limit: memory.jsHeapSizeLimit });
            }
            if (alive) setImageCount(document.images.length);
            if (alive && navigator.storage?.estimate) {
                const estimate = await navigator.storage.estimate();
                const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
                if (alive) setStorage({ usage: estimate.usage || 0, quota: estimate.quota || 0, persisted });
            }
        };
        void read();
        const timer = setInterval(() => void read(), 1500);
        return () => {
            alive = false;
            clearInterval(timer);
        };
    }, []);

    const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
    const estimate = useMemo(() => {
        const displayPx = displayPixelsFor(scale, nodeWidth);
        const tier = thumbSizeForDisplay(displayPx);
        const tierPixels = tier > 0 ? tier * Math.round(tier * 1.5) * 4 : 0;
        const legacyPerNode = 1280 * 1920 * 4;
        return {
            displayPx,
            tier,
            current: tierPixels * nodeCount,
            legacy: legacyPerNode * nodeCount,
            saved: legacyPerNode * nodeCount - tierPixels * nodeCount,
        };
    }, [nodeCount, nodeWidth, scale]);

    return (
        <main className="h-full overflow-y-auto bg-background">
            <div className="mx-auto max-w-5xl px-6 py-6">
                <div className="mb-5 flex items-start justify-between gap-4">
                    <div>
                        <h1 className="text-xl font-semibold text-stone-950 dark:text-stone-100">画布基准页 / Canvas bench</h1>
                        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-stone-500">
                            在真实浏览器里复现 docs/storage-architecture.md 的量化指标：位图解码成本、文档序列化成本、存储配额与当前堆占用。本页不写入任何数据。
                        </p>
                    </div>
                    <Link to="/canvas" className="shrink-0 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 transition hover:bg-stone-100 dark:border-stone-800 dark:text-stone-300 dark:hover:bg-stone-900">
                        返回画布
                    </Link>
                </div>

                <Section title="运行环境" description="解码成本与设备像素比强相关，换机器请重测。">
                    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                        <Stat label="设备像素比 DPR" value={String(dpr)} hint="封顶按 2 计算缩略图档位" />
                        <Stat label="逻辑核心数" value={String(navigator.hardwareConcurrency || "?")} />
                        <Stat label="OPFS" value={typeof navigator.storage?.getDirectory === "function" ? "可用" : "不可用"} />
                        <Stat label="OffscreenCanvas" value={typeof OffscreenCanvas === "undefined" ? "不可用" : "可用"} />
                    </div>
                </Section>

                <Section title="内存与存储" description="Chrome 任务管理器里看到的渲染进程内存 = JS 堆 + 已解码位图 + GPU 缓冲。">
                    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                        <Stat label="JS 堆已用" value={heap ? formatBytes(heap.used) : "不支持"} hint={heap ? `上限 ${formatBytes(heap.limit)}` : "performance.memory 仅 Chromium 提供"} />
                        <Stat label="已解码 <img> 数" value={String(imageCount)} hint="本页自身，非画布" />
                        <Stat label="存储已用" value={storage ? formatBytes(storage.usage) : "统计中"} hint={storage ? `配额 ${formatBytes(storage.quota)}` : undefined} />
                        <Stat label="持久化授权" value={storage ? (storage.persisted ? "已授权" : "未授权") : "统计中"} hint="未授权时浏览器可能在磁盘紧张时清理数据" />
                    </div>
                </Section>

                <Section title="位图解码基准" description="位图内存恒为 宽 × 高 × 4 字节，与 CSS 显示尺寸无关；这也是画布内存的主要来源。">
                    <div className="overflow-hidden rounded-lg border border-stone-200 dark:border-stone-800">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-stone-50 text-stone-500 dark:bg-stone-900">
                                <tr>
                                    <th className="px-3 py-2 font-medium">档位</th>
                                    <th className="px-3 py-2 font-medium">解码尺寸 (2:3)</th>
                                    <th className="px-3 py-2 font-medium">解码耗时</th>
                                    <th className="px-3 py-2 font-medium">单张位图</th>
                                    <th className="px-3 py-2 font-medium">200 张合计</th>
                                </tr>
                            </thead>
                            <tbody className="font-mono text-stone-700 dark:text-stone-300">
                                {decodes.length === 0 ? (
                                    <tr>
                                        <td className="px-3 py-3 text-stone-400" colSpan={5}>
                                            测量中…
                                        </td>
                                    </tr>
                                ) : (
                                    decodes.map((sample) => (
                                        <tr key={sample.tier} className="border-t border-stone-100 dark:border-stone-800">
                                            <td className="px-3 py-2">{sample.tier}px</td>
                                            <td className="px-3 py-2">
                                                {sample.width}×{sample.height}
                                            </td>
                                            <td className="px-3 py-2">{sample.ms.toFixed(1)} ms</td>
                                            <td className="px-3 py-2">{formatBytes(sample.bitmapBytes)}</td>
                                            <td className="px-3 py-2">{formatBytes(sample.bitmapBytes * 200)}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </Section>

                <Section title="文档序列化基准" description="每次保存都会把当前工程文档 JSON 序列化；节点数越多，主线程阻塞越久。">
                    <div className="overflow-hidden rounded-lg border border-stone-200 dark:border-stone-800">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-stone-50 text-stone-500 dark:bg-stone-900">
                                <tr>
                                    <th className="px-3 py-2 font-medium">节点数</th>
                                    <th className="px-3 py-2 font-medium">JSON 体积</th>
                                    <th className="px-3 py-2 font-medium">stringify</th>
                                    <th className="px-3 py-2 font-medium">structuredClone</th>
                                </tr>
                            </thead>
                            <tbody className="font-mono text-stone-700 dark:text-stone-300">
                                {serializes.length === 0 ? (
                                    <tr>
                                        <td className="px-3 py-3 text-stone-400" colSpan={4}>
                                            测量中…
                                        </td>
                                    </tr>
                                ) : (
                                    serializes.map((sample) => (
                                        <tr key={sample.nodes} className="border-t border-stone-100 dark:border-stone-800">
                                            <td className="px-3 py-2">{sample.nodes}</td>
                                            <td className="px-3 py-2">{formatBytes(sample.jsonBytes)}</td>
                                            <td className="px-3 py-2">{sample.stringifyMs.toFixed(2)} ms</td>
                                            <td className="px-3 py-2">{sample.cloneMs.toFixed(2)} ms</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </Section>

                <Section title="缩略图档位估算器" description="按当前缩放下节点真正绘制的像素选择档位；档位由 thumbSizeForDisplay 计算，与画布实际行为一致。">
                    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                        <label className="text-xs text-stone-500">
                            节点数
                            <input type="number" min={1} value={nodeCount} onChange={(event) => setNodeCount(Math.max(1, Number(event.target.value) || 1))} className="mt-1 w-full rounded-md border border-stone-200 bg-transparent px-2 py-1.5 font-mono text-sm text-stone-900 dark:border-stone-800 dark:text-stone-100" />
                        </label>
                        <label className="text-xs text-stone-500">
                            节点宽 (canvas px)
                            <input type="number" min={40} value={nodeWidth} onChange={(event) => setNodeWidth(Math.max(40, Number(event.target.value) || 40))} className="mt-1 w-full rounded-md border border-stone-200 bg-transparent px-2 py-1.5 font-mono text-sm text-stone-900 dark:border-stone-800 dark:text-stone-100" />
                        </label>
                        <label className="text-xs text-stone-500">
                            画布缩放 k
                            <input type="number" step={0.05} min={0.05} max={5} value={scale} onChange={(event) => setScale(Math.min(5, Math.max(0.05, Number(event.target.value) || 0.05)))} className="mt-1 w-full rounded-md border border-stone-200 bg-transparent px-2 py-1.5 font-mono text-sm text-stone-900 dark:border-stone-800 dark:text-stone-100" />
                        </label>
                        <Stat label="实际绘制像素" value={`${Math.round(estimate.displayPx)} px`} hint={`DPR 按 ${Math.min(dpr, 2)} 计`} />
                    </div>
                    <div className="mt-2 rounded-lg border border-stone-200 p-3 text-xs leading-relaxed dark:border-stone-800">
                        <div className="font-mono text-stone-900 dark:text-stone-100">
                            选用档位：{estimate.tier > 0 ? `${estimate.tier}px` : "不解码（以色块占位）"}
                        </div>
                        <div className="mt-1 font-mono text-stone-500">
                            旧策略（恒 1280）：{formatBytes(estimate.legacy)} → 新策略：{formatBytes(estimate.current)}
                            {estimate.saved > 0 ? `（节省 ${formatBytes(estimate.saved)}，${Math.round((estimate.saved / Math.max(1, estimate.legacy)) * 100)}%）` : ""}
                        </div>
                        <div className="mt-1 text-stone-400">估算按 2:3 竖图计算，实际图像比例不同会有偏差。</div>
                    </div>
                </Section>

                <p className="mt-8 text-[11px] leading-relaxed text-stone-400">
                    提示：位图内存由浏览器渲染进程持有，JS 堆数字看不出来。判断真实占用请用 Chrome 任务管理器（渲染进程）或系统活动监视器，同时把画布缩放推到你平时最卡的那个档位。
                </p>
            </div>
        </main>
    );
}
