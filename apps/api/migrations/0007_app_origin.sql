-- 앱 안의 브라우저로 등록한 기기의 앱 서명. 이런 앱은 사이트 주소 대신 자기 서명을 보낸다. 일반 브라우저면 null
ALTER TABLE credentials ADD COLUMN app_origin TEXT;
