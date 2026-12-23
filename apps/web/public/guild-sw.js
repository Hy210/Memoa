self.addEventListener("push", event => {
  event.waitUntil(self.registration.showNotification("메모아 · 플래그 레이스", {
    body: "수요일 랭킹 기준으로 길드 플래그가 10,000점 미만이에요. 게임에서 최신 점수를 확인하세요.",
    icon: "/icon-192.png",
    tag: "guild-flag",
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/#/guild"));
});
