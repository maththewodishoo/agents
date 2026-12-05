import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import agents from "agents/vite";
import { defineConfig } from "vite";

export default defineConfig({
  // Workspace-linked packages (agents/react → partysocket/react) can otherwise
  // resolve a second React copy in dev, which breaks every hook at runtime.
  resolve: { dedupe: ["react", "react-dom"] },
  // The AI binding has no local implementation, so by default it would force a
  // remote proxy and require Cloudflare credentials for `vite dev`. Disabling
  // remote bindings locally lets the studio boot offline and report AI as
  // unavailable; deployed Workers still receive the real binding.
  plugins: [agents(), react(), cloudflare({ remoteBindings: false })]
});
