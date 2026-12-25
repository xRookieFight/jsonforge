import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron";
import renderer from "vite-plugin-electron-renderer";
import { resolve } from "node:path";
export default defineConfig(({ mode }) => {
    const isElectron = mode === "electron";
    return {
        base: process.env.VITE_BASE_PATH ?? "./",
        resolve: {
            alias: {
                "@": resolve(__dirname, "src"),
                "@core": resolve(__dirname, "src/core"),
                "@ui": resolve(__dirname, "src/ui"),
                "@platform": resolve(__dirname, "src/platform"),
                "@state": resolve(__dirname, "src/state"),
                "@hooks": resolve(__dirname, "src/hooks")
            }
        },
        plugins: [
            react(),
            ...(isElectron
                ? [
                    electron([
                        {
                            entry: "electron/main.ts",
                            vite: {
                                build: {
                                    outDir: "dist-electron",
                                    emptyOutDir: false,
                                    rollupOptions: {
                                        external: ["electron", "discord-rpc", "electron-updater"]
                                    }
                                }
                            }
                        },
                        {
                            onstart: ({ reload }) => reload(),
                            vite: {
                                build: {
                                    outDir: "dist-electron",
                                    emptyOutDir: false,
                                    // The package is ESM, and Electron only takes a .cjs preload there.
                                    lib: { entry: "electron/preload.ts", formats: ["cjs"], fileName: () => "preload.cjs" },
                                    rollupOptions: { external: ["electron"] }
                                }
                            }
                        }
                    ]),
                    renderer()
                ]
                : [])
        ],
        build: {
            outDir: "dist",
            sourcemap: true,
            target: "es2022",
            rollupOptions: {
                output: {
                    // Rolldown (Vite 8) only takes the function form here.
                    manualChunks(id) {
                        if (!id.includes("node_modules"))
                            return undefined;
                        if (id.includes("monaco-editor") || id.includes("@monaco-editor"))
                            return "monaco";
                        if (/node_modules\/(react|react-dom|scheduler|zustand|immer)\//.test(id))
                            return "vendor";
                        return undefined;
                    }
                }
            }
        },
        server: {
            port: 5173,
            strictPort: true,
            host: true
        }
    };
});
