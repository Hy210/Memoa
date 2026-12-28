import { useEffect, useState } from "react";
import type { GuildService } from "../../provider";
import { isSignedOut } from "../../server/errors";

export function useGuildNotification(service: GuildService | undefined, onExpired: () => void) {
  const [active, setActive] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const enabled = !!service?.canPush();
  const [busy, setBusy] = useState(enabled);
  useEffect(() => {
    if (!service || !enabled) return;
    let current = true;
    void service
      .alertHero()
      .then((id) => {
        if (current) setActive(id);
      })
      .catch((e) => {
        if (!current) return;
        if (isSignedOut(e)) onExpired();
        else setMessage("알림 설정을 확인하지 못했어요.");
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [service, enabled, onExpired]);

  /** 알림을 받을 캐릭터를 바꾼다. null이면 끈다. 실패하면 false */
  async function change(id: string | null): Promise<boolean> {
    if (!service || busy) return false;
    setBusy(true);
    setMessage("");
    try {
      await service.changeAlert(id);
      setActive(id);
      return true;
    } catch (e) {
      if (isSignedOut(e)) onExpired();
      else
        setMessage(
          Notification.permission === "denied"
            ? "기기와 브라우저 설정에서 메모아 알림을 허용해 주세요."
            : "알림 설정에 실패했어요. 권한과 연결을 확인해 주세요.",
        );
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { active, message, enabled, busy, change };
}
