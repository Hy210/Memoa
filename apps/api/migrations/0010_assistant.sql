-- UTC 날짜별로 사용자 한 행만 유지한다. 대화와 질문은 저장하지 않는다.
CREATE TABLE assistant_usage (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 day INTEGER NOT NULL,
 calls INTEGER NOT NULL,
 neurons REAL NOT NULL
) STRICT;

-- 신고 유형별 일일 건수만 모은다.
CREATE TABLE assistant_feedback (
 day INTEGER NOT NULL,
 reason TEXT NOT NULL,
 total INTEGER NOT NULL,
 PRIMARY KEY(day,reason)
) STRICT;
