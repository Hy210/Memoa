-- 결정 판매 한도는 메이플ID마다 따로다. 식별자 대신 명단에서의 순서만 저장하고 명단을 조회할 때 전체를 함께 바꾼다
ALTER TABLE heroes ADD COLUMN account INTEGER NOT NULL DEFAULT 0;
