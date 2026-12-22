-- 이미 들어온 사용자가 지금 기기를 등록할 때의 주인. 등록 링크로 온 요청은 invite_hash를 쓴다
ALTER TABLE challenges ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE CASCADE;
