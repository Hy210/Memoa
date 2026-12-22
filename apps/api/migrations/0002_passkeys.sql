-- 등록한 기기(패스키). 공개키만 있으며 지문이나 PIN은 기기 밖으로 나오지 않는다.
CREATE TABLE credentials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  used_at INTEGER NOT NULL
) STRICT;
CREATE INDEX credentials_user ON credentials (user_id);

-- 기기 등록 코드. 한 번 쓰면 지운다. 원본 코드는 저장하지 않는다
CREATE TABLE invites (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;

-- 진행 중인 패스키 요청. 응답을 확인하기 전에 지워 재사용을 막는다. 등록이면 invite_hash가 있다
CREATE TABLE challenges (
  challenge TEXT PRIMARY KEY,
  invite_hash TEXT,
  expires_at INTEGER NOT NULL
) STRICT;

-- 기기를 지우면 그 기기의 로그인도 끊긴다. 모의 계정 세션은 null
ALTER TABLE sessions ADD COLUMN credential_id TEXT REFERENCES credentials(id) ON DELETE CASCADE;
