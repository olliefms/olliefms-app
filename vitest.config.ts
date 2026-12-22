import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    environmentOptions: { jsdom: { url: "https://fleet.example.com/" } },
    include: ["test/**/*.test.{ts,tsx}"],
  },
  define: {
    __APP_VERSION__: '"0.0.0-test"',
    __BUILD__: '"test"',
    __SOURCE_URL__: '"https://example.com/source"',
  },
});
