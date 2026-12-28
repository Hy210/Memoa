-- 패스키를 없애고 로그인한 기기를 세션으로 센다. 이전 코드도 읽을 수 있게 열만 더하고, 비운 credentials와 challenges 테이블은 남겨 둔다
ALTER TABLE sessions ADD COLUMN name TEXT NOT NULL DEFAULT '내 기기';
ALTER TABLE sessions ADD COLUMN used_at INTEGER NOT NULL DEFAULT 0;
UPDATE sessions SET used_at = expires_at - 2592000000,
  name = coalesce((SELECT name FROM credentials WHERE id = sessions.credential_id), name);
-- 패스키를 지울 때 지금 로그인까지 끊기지 않게 먼저 떼어 낸다
UPDATE sessions SET credential_id = NULL;
DELETE FROM challenges;
DELETE FROM credentials;
