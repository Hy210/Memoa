-- 오류 신고의 내용은 디스코드에만 둔다. 여기에는 기한이 지난 글을 찾아 지울 정보만 남긴다.
-- 사용자를 지워도 디스코드 글을 지울 때까지 행이 필요해 외래 키를 걸지 않는다.
CREATE TABLE assistant_reports (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id TEXT NOT NULL,
 thread TEXT,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX assistant_reports_expiry ON assistant_reports(expires_at);
