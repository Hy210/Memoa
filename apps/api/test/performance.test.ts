import { expect, test } from "vitest";
import { weekOf } from "@memoa/core";
import { readDashboard, readRevenueWeek } from "../src/dashboard";
import { openDatabase } from "./setup";

test("20캐릭터, 52주차의 대시보드 응답 크기와 상세 조회 범위", async () => {
  const store = await openDatabase();
  try {
    const { db } = store;
    const now = Date.parse("2026-12-23T10:00:00+09:00");
    const connection = { id: "a", mock: "a", credential: null };
    const session = { id: "s", name: "내 기기", connection, user: "mock-a", mock: true, usedAt: now };
    const weeks = Array.from({ length: 52 }, (_, i) => weekOf(now - i * 7 * 86400000));
    const sales = Array.from({ length: 10 }, (_, i) => ({ name: "합성 보스 " + i, price: 12345678 }));
    await db.batch([
      db.prepare("INSERT INTO users VALUES ('mock-a')"),
      db.prepare("INSERT INTO connections(id,user_id,mock) VALUES ('a','mock-a','a')"),
      db
        .prepare(
          `INSERT INTO heroes (connection_id,id,ocid,name,world,job,level,tracked,listed_at,listed)
        SELECT 'a','h'||key,'o'||key,'합성'||key,'루나','팬텀',250,1,?,1 FROM json_each(?)`,
        )
        .bind(now, JSON.stringify(Array(20).fill(0))),
      db
        .prepare(`INSERT INTO income SELECT 'a',w.value,h.id,?,? FROM heroes h CROSS JOIN json_each(?) w`)
        .bind(now, JSON.stringify(sales), JSON.stringify(weeks)),
    ]);
    const snapshot = await readDashboard(db, session, now);
    expect(snapshot.archive).toEqual(weeks.slice(4));
    expect(Object.keys(snapshot.ledger)).toHaveLength(4);
    const oldest = weeks[51]!;
    const patch = await readRevenueWeek(db, connection.id, oldest, now);
    expect(Object.keys(patch.ledger![oldest]!)).toHaveLength(20);
    const bytes = Buffer.byteLength(JSON.stringify(snapshot));
    const fullLedger = Object.fromEntries(weeks.map((week) => [week, patch.ledger![oldest]]));
    const full = Buffer.byteLength(JSON.stringify({ ...snapshot, archive: undefined, ledger: fullLedger }));
    console.info(
      `합성 데이터 JSON 크기 · 전체 ${full} B · 첫 화면 ${bytes} B · 과거 한 주 ${Buffer.byteLength(JSON.stringify(patch))} B`,
    );
    expect(bytes).toBeLessThan(full / 5);
  } finally {
    await store.close();
  }
});
