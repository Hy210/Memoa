import type { ReactNode } from "react";
import { art } from "../artwork";
import { ROUTES } from "../route";
import { Sprite } from "./marks";

/** 로고와 화면 메뉴. 오른쪽에는 모드별 상태와 버튼이 온다. */
export const TopBar = ({ route, children }: { route: string; children: ReactNode }) => (
  <header className="topbar">
    <h1><img src={art("leaf")} alt="" />memoa <small>메모아</small></h1>
    <nav className="pages" aria-label="화면">
      {ROUTES.map(({ path, label, icon, beta }) => (
        <a key={path} href={`#/${path}`} aria-current={route === path ? "page" : undefined}>
          <Sprite src={art(icon)} />{label}{beta && <span className="beta">beta</span>}
        </a>
      ))}
    </nav>
    {children}
  </header>
);
