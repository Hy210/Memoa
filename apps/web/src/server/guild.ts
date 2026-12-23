import type { GuildService } from "../provider";
import { read, request } from "./request";

const path = "/guild/alert";

const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function alertHero() {
  const registration = await navigator.serviceWorker.getRegistration("/");
  const sub = await registration?.pushManager.getSubscription();
  if (!sub) return null;
  return (await read<{ id: string | null }>("POST", path, { action: "status", endpoint: sub.endpoint })).id;
}

async function changeAlert(id: string | null) {
  if (id && await Notification.requestPermission() !== "granted") throw new Error("permission");
  await navigator.serviceWorker.register("/guild-sw.js");
  const registration = await navigator.serviceWorker.ready;
  const manager = registration.pushManager;
  let sub = await manager.getSubscription();
  if (!id) {
    if (sub) {
      await request("POST", path, { action: "off", endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
    return;
  }
  if (!sub) {
    const { key } = await read<{ key: string }>("POST", path, { action: "key" });
    const applicationServerKey = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
    sub = await manager.subscribe({ userVisibleOnly: true, applicationServerKey });
  }
  await request("POST", path, { action: "on", id, endpoint: sub.endpoint });
}

export const guildService: GuildService = {
  canPush, alertHero, changeAlert,
  load: id => read("POST", "/guild", { id }),
  population: (id,date) => read("POST", "/guild/population", { id,date }),
};
