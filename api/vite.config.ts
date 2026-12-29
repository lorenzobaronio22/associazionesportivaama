import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [
    cloudflare({
      persistState: { path: ".cloudflare/state" },
      remoteBindings: false,
      inspectorPort: false,
    }),
  ],
  resolve: { tsconfigPaths: true },
  server: { host: "127.0.0.1", port: 8787, strictPort: true, cors: false },
});
