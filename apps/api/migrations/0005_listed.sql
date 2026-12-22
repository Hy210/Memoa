-- 최신 명단에 있는지. 조회할 때마다 모든 캐릭터의 listed_at을 다시 쓰지 않으려고 바뀐 행만 고친다
ALTER TABLE heroes ADD COLUMN listed INTEGER NOT NULL DEFAULT 1;
UPDATE heroes SET listed = 0
WHERE listed_at <> (SELECT fetched_at FROM cache WHERE cache.connection_id = heroes.connection_id AND resource = 'roster');
