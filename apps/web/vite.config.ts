import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 개발: npm run dev → http://localhost:5173 (API는 3100 서버로 전달)
// 미리보기: npm run build:demo → dist-demo (서버 없이 샘플 데이터로 동작)
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:3100" } },
  build: { chunkSizeWarningLimit: 1500 },
});
