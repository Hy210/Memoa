import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { demoProvider } from "./demo/provider";
import { watchInstall } from "./install";
import { Root } from "./Root";
import { serverProvider } from "./server/provider";
import "./styles/index.css";

// workers.dev는 http도 그대로 열어 주므로 키를 넣기 전에 https로 옮긴다. 서버도 http 요청을 거부한다
if (!window.isSecureContext) location.replace(location.href.replace(/^http:/, "https:"));

// npm run dev와 build는 예시 모드, build:server는 메모아 서버를 쓴다
const provider = import.meta.env.MODE === "server" ? serverProvider() : demoProvider(window.location.search);

watchInstall();

// 새 버전을 올리면 열려 있던 화면이 찾는 옛 파일이 사라진다. 한 번만 새로 불러온다
const RELOADED = "memoa.reloaded";
window.addEventListener("vite:preloadError", () => {
  if (Date.now() - Number(sessionStorage.getItem(RELOADED)) < 60_000) return;
  sessionStorage.setItem(RELOADED, String(Date.now()));
  location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root provider={provider} />
  </StrictMode>,
);
