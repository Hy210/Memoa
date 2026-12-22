import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { demoProvider } from "./demo/provider";
import { Root } from "./Root";
import { serverProvider } from "./server/provider";
import "./styles.css";

// npm run dev와 build는 예시 모드, build:server는 메모아 서버를 쓴다
const provider = import.meta.env.MODE === "server" ? serverProvider() : demoProvider(window.location.search);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root provider={provider} />
  </StrictMode>,
);
