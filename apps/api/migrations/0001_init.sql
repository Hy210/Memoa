-- 시각은 모두 UTC 밀리초다.
CREATE TABLE users (
  id TEXT PRIMARY KEY
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, -- 쿠키 값의 SHA-256. 원본은 저장하지 않는다
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;

-- 넥슨 연결. 다른 계정으로 바꾸면 새 행을 만들어 이전 기록과 섞이지 않게 한다.
CREATE TABLE connections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  mock_account TEXT NOT NULL, -- 실제 키 보관 방식은 실연동 전에 정한다
  blocked_until INTEGER NOT NULL DEFAULT 0, -- 429를 받은 뒤 호출을 멈추는 시각
  refresh_at INTEGER NOT NULL DEFAULT 0 -- 다음 전체 새로고침이 가능한 시각
) STRICT;

CREATE TABLE heroes (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  ocid TEXT NOT NULL,
  name TEXT NOT NULL,
  world TEXT NOT NULL,
  job TEXT NOT NULL,
  level INTEGER NOT NULL,
  tracked INTEGER NOT NULL DEFAULT 0,
  listed_at INTEGER NOT NULL, -- 마지막으로 명단에 나온 조회. 최신 명단에 없으면 숨기고 기록은 남긴다
  PRIMARY KEY (connection_id, id),
  UNIQUE (connection_id, ocid)
) STRICT, WITHOUT ROWID;

-- 항목(roster, events, hero:ID)별 마지막 정상 기록과 호출 예약
CREATE TABLE cache (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  resource TEXT NOT NULL,
  data TEXT, -- 해석을 마친 값. 원문은 저장하지 않는다
  fetched_at INTEGER,
  reservation TEXT NOT NULL,
  retry_at INTEGER NOT NULL,
  PRIMARY KEY (connection_id, resource)
) STRICT, WITHOUT ROWID;

CREATE TABLE calls (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  at INTEGER NOT NULL
) STRICT;
CREATE INDEX calls_at ON calls (connection_id, at);

CREATE TABLE income (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  week TEXT NOT NULL,
  hero_id TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  sales TEXT NOT NULL, -- 기록 당시 가격을 포함한 [{name, price}]
  PRIMARY KEY (connection_id, week, hero_id)
) STRICT, WITHOUT ROWID;

-- 완료 목록과 따로 둬서 보스가 응답에서 잠시 빠져도 인원이 남는다
CREATE TABLE party (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  week TEXT NOT NULL,
  hero_id TEXT NOT NULL,
  boss TEXT NOT NULL,
  size INTEGER NOT NULL,
  PRIMARY KEY (connection_id, week, hero_id, boss)
) STRICT, WITHOUT ROWID;
