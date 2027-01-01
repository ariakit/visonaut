import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const worker = cloudflare({ viteEnvironment: { name: "ssr" } });

export default defineConfig(({ mode }) => {
  // The fence Worker answers every path, so its build has no application and no
  // static file.
  if (mode === "live-fence") {
    return { publicDir: false, plugins: [worker] };
  }
  return {
    build: {
      // Vite inlines a small font as a `data:` URL, and the policy of the
      // document (`font-src 'self'`) blocks it. A font stays a file.
      assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/u.test(file) ? false : undefined),
    },
    plugins: [worker, tanstackStart(), react(), tailwindcss()],
  };
});
