import { useEffect, useRef, useState } from "react";
import type { GuildRanking } from "@memoa/core";
import type { GuildService } from "../../provider";
import { explain, isSignedOut } from "../../server/errors";

export function useGuildRanking(
  service: GuildService | undefined,
  id: string,
  visible: boolean,
  onExpired: () => void,
) {
  const [guild, setGuild] = useState<GuildRanking | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const finished = useRef(-1);
  useEffect(() => {
    if (!service || !visible || finished.current === attempt) return;
    let current = true;
    async function query(api: GuildService) {
      setBusy(true);
      setError("");
      let scoresLoaded = false;
      try {
        const data = await api.load(id);
        if (!current) return;
        setGuild(data);
        scoresLoaded = true;
        if (!data?.rank || data.rankedGuilds) {
          finished.current = attempt;
          return;
        }
        // 요청 중 탭을 떠나거나 캐릭터가 바뀌면 다음 페이지를 요청하지 않는다.
        for (let i = 0; current && i < 16; i++) {
          const { total, pending } = await api.population(id, data.date);
          if (!current) return;
          if (!pending) {
            finished.current = attempt;
            setGuild({ ...data, rankedGuilds: total });
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
      } catch (e) {
        if (!current) return;
        if (isSignedOut(e)) onExpired();
        else
          setError((scoresLoaded ? "월드 상위 비율을 계산하지 못했어요. " : "랭킹을 불러오지 못했어요. ") + explain(e));
      } finally {
        if (current) setBusy(false);
      }
    }
    const timer = setTimeout(() => void query(service), 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [service, id, visible, attempt, onExpired]);
  return { guild, busy, error, refresh: () => setAttempt((n) => n + 1) };
}
