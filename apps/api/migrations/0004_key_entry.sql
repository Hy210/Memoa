-- 로그인 전 넥슨 키 확인 횟수. 공개 주소에서 키 확인 창구로 쓰이지 않게 전체 횟수를 제한한다
CREATE TABLE attempts (
  at INTEGER NOT NULL
) STRICT;
CREATE INDEX attempts_at ON attempts (at);
