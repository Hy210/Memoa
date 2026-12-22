-- 여기까지 소유자에게 붙어 있던 연결은 모두 가짜 넥슨이었다. 실제 키를 연결할 수 있게 지운다.
DELETE FROM connections WHERE user_id NOT LIKE 'mock-%';

-- 모의 계정 이름. 실제 연결이면 null
ALTER TABLE connections ADD COLUMN mock TEXT;
UPDATE connections SET mock = mock_account;
ALTER TABLE connections DROP COLUMN mock_account;

-- KEY_SECRET으로 암호화한 넥슨 키. 연결을 해제하면 null
ALTER TABLE connections ADD COLUMN credential TEXT;
