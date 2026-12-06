import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as zlib from "node:zlib";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const webDir = dirname(fileURLToPath(import.meta.url));

function setCorsHeaders(req: IncomingMessage, res: ServerResponse) {
    const origin = req.headers.origin;
    if (origin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
    } else {
        res.setHeader("Access-Control-Allow-Origin", "*");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, PATCH, OPTIONS, HEAD");
    res.setHeader(
        "Access-Control-Allow-Headers",
        (req.headers["access-control-request-headers"] as string) || "Content-Type, Authorization, X-Requested-With, Accept, Origin, *"
    );
    res.setHeader("Access-Control-Expose-Headers", "*");
    res.setHeader("Access-Control-Max-Age", "86400");
}

// Dev-server forward proxy for CORS-blocked API targets (relay/中转 API providers usually
// do not send CORS headers). Frontend calls /api-proxy?target=<full api url>; this middleware
// forwards the request server-side and streams the response back, bypassing browser CORS.
function apiProxyPlugin(): Plugin {
    return {
        name: "canvas-api-proxy",
        apply: "serve",
        configureServer(server) {
            server.middlewares.use("/api-proxy", (req, res, next) => {
                void (async () => {
                    // Always guarantee CORS headers on every response (preflight, normal, or error)
                    setCorsHeaders(req, res);

                    // Preflight OPTIONS should be answered directly and immediately without hitting upstream
                    if (req.method === "OPTIONS") {
                        res.statusCode = 204;
                        res.end();
                        return;
                    }

                    try {
                        const url = new URL(req.url || "", "http://localhost");
                        const target = url.searchParams.get("target");
                        if (!target) {
                            res.statusCode = 400;
                            res.setHeader("Content-Type", "application/json; charset=utf-8");
                            res.end(JSON.stringify({ error: { message: "missing target parameter" } }));
                            return;
                        }
                        const targetUrl = new URL(target);

                        // Strip browser-specific and hop-by-hop headers before contacting upstream
                        const strippedHeaders = new Set([
                            "host",
                            "connection",
                            "content-length",
                            "transfer-encoding",
                            "origin",
                            "referer",
                            "sec-fetch-mode",
                            "sec-fetch-site",
                            "sec-fetch-dest",
                            "sec-ch-ua",
                            "sec-ch-ua-mobile",
                            "sec-ch-ua-platform",
                        ]);
                        const headers: Record<string, string> = {};
                        for (const [key, value] of Object.entries(req.headers)) {
                            if (!value || strippedHeaders.has(key.toLowerCase())) continue;
                            headers[key] = Array.isArray(value) ? value.join(", ") : value;
                        }
                        headers.host = targetUrl.host;
                        // Node's undici fetch only decodes gzip/deflate (not br/zstd), and we forward the body
                        // as-is while stripping content-encoding below. Force identity so bytes stay plain.
                        headers["accept-encoding"] = "identity";

                        const body = ["POST", "PUT", "PATCH"].includes(req.method || "") ? await readRequestBody(req) : undefined;
                        const controller = new AbortController();
                        const cancel = () => {
                            if (!controller.signal.aborted) controller.abort(new DOMException("canceled", "AbortError"));
                        };
                        const timeout = setTimeout(cancel, 300_000);
                        const onClientClose = () => cancel();
                        req.on("close", onClientClose);

                        let upstream: Response | undefined;
                        let lastFetchError: unknown;

                        // Retry once on transient network/TLS resets common in VPN/proxy environments
                        for (let attempt = 0; attempt < 2; attempt++) {
                            if (controller.signal.aborted) break;
                            try {
                                upstream = await fetch(targetUrl, {
                                    method: req.method,
                                    headers,
                                    body: body ? new Uint8Array(body) : undefined,
                                    signal: controller.signal,
                                });
                                lastFetchError = null;
                                break;
                            } catch (error) {
                                lastFetchError = error;
                                if (attempt === 0 && !controller.signal.aborted) {
                                    await new Promise((r) => setTimeout(r, 400));
                                }
                            }
                        }

                        if (!upstream) {
                            throw lastFetchError || new Error("Upstream connection failed");
                        }

                        // Diagnose upstream responses: status, content-type, size (helpful for image-API compatibility issues).
                        console.log(
                            `[api-proxy] ${req.method} ${targetUrl.href} -> ${upstream.status} ${upstream.headers.get("content-type") || "no-content-type"} len=${upstream.headers.get("content-length") || (upstream.body ? "streamed" : "0")}`,
                        );

                        res.statusCode = upstream.status;

                        // Filter out hop-by-hop and upstream CORS headers so they never collide with our standard CORS headers
                        const ignoredResponseHeaders = new Set([
                            "content-encoding",
                            "content-length",
                            "transfer-encoding",
                            "connection",
                            "access-control-allow-origin",
                            "access-control-allow-credentials",
                            "access-control-allow-methods",
                            "access-control-allow-headers",
                            "access-control-expose-headers",
                            "access-control-max-age",
                        ]);

                        upstream.headers.forEach((value, key) => {
                            if (!ignoredResponseHeaders.has(key.toLowerCase())) {
                                res.setHeader(key, value);
                            }
                        });

                        // Ensure our clean CORS headers remain intact
                        setCorsHeaders(req, res);

                        const finish = () => {
                            clearTimeout(timeout);
                            req.off("close", onClientClose);
                        };

                        if (upstream.body) {
                            // If undici left the body compressed (br/zstd are not auto-decoded), decompress here.
                            const contentEncoding = (upstream.headers.get("content-encoding") || "").toLowerCase();
                            if (contentEncoding && contentEncoding !== "identity") {
                                const compressed = Buffer.from(await upstream.arrayBuffer());
                                let decoded: Buffer = compressed;
                                try {
                                    decoded =
                                        contentEncoding === "br"
                                            ? brotliDecompressSync(compressed)
                                            : contentEncoding === "zstd" && typeof (zlib as Record<string, unknown>).zstdDecompressSync === "function"
                                                ? ((zlib as Record<string, unknown>).zstdDecompressSync as (buf: Buffer) => Buffer)(compressed)
                                               : contentEncoding === "gzip"
                                                 ? gunzipSync(compressed)
                                                 : contentEncoding === "deflate"
                                                   ? inflateSync(compressed)
                                                   : compressed;
                                } catch (error) {
                                    console.warn(`[api-proxy] ${contentEncoding} decompression failed (${target}): ${error instanceof Error ? error.message : String(error)}`);
                                }
                                finish();
                                res.end(decoded);
                                return;
                            }
                            const stream = Readable.fromWeb(upstream.body as import("node:stream/web").ReadableStream);
                            stream.on("close", finish);
                            stream.on("error", (error) => {
                                console.warn(`[api-proxy] stream error (${target}): ${error instanceof Error ? error.message : String(error)}`);
                                res.destroy();
                            });
                            res.on("close", () => stream.destroy());
                            stream.pipe(res);
                        } else {
                            finish();
                            res.end();
                        }
                    } catch (error) {
                        if (!res.headersSent) {
                            setCorsHeaders(req, res);
                            res.statusCode = 502;
                            res.setHeader("Content-Type", "application/json; charset=utf-8");
                            res.end(
                                JSON.stringify({
                                    error: {
                                        message: `代理转发失败: ${error instanceof Error ? error.message : String(error)}`,
                                        type: "proxy_error",
                                    },
                                }),
                            );
                        } else {
                            res.destroy();
                        }
                    }
                })();
            });
        },
    };
}

function readRequestBody(req: IncomingMessage): Promise<Buffer | undefined> {
    return new Promise((resolveBody) => {
        const chunks: Buffer[] = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", () => resolveBody(chunks.length ? Buffer.concat(chunks) : undefined));
        req.on("error", () => resolveBody(undefined));
    });
}

export default defineConfig({
    base: process.env.VITE_BASE || "/",
    plugins: [react(), apiProxyPlugin()],
    server: {
        cors: true,
    },
    resolve: {
        alias: {
            "@": resolve(webDir, "src"),
        },
    },
});
