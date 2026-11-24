ALTER TABLE course ADD COLUMN cover text, ADD COLUMN cover_alt text;
UPDATE course SET cover='/photos/busan-coast.webp', cover_alt='바다와 해운대 해변을 따라 이어지는 부산의 도시 풍경' WHERE id=11;
UPDATE course SET cover='/photos/gwangalli-night.webp', cover_alt='밤바다 위로 푸른 조명이 켜진 광안대교' WHERE id=12;
UPDATE course SET cover='/photos/igidae-walk.webp', cover_alt='이기대의 바위 해안과 숲 사이로 이어지는 산책로' WHERE id=13;
ALTER TABLE course ALTER COLUMN cover SET NOT NULL, ALTER COLUMN cover_alt SET NOT NULL;

ALTER TABLE shop ADD COLUMN photo_alt text, ADD COLUMN venue_photo text, ADD COLUMN venue_alt text;
UPDATE shop SET photo='/photos/haeundae-galbi.webp', photo_alt='숯불 석쇠 위에서 구운 뼈갈비',
  venue_photo='/photos/haeundae-grill-room.webp', venue_alt='목재 창가와 테이블 화로가 있는 해운대 갈비집 내부' WHERE id=1;
UPDATE shop SET photo='/photos/gwangalli-latte.webp', photo_alt='광안리 바다를 배경으로 창가에 놓인 아이스 라테',
  venue_photo='/photos/gwangalli-cafe-room.webp', venue_alt='광안리 바다를 향해 열린 카페 창과 나무 좌석' WHERE id=2;
UPDATE shop SET photo='/photos/igidae-ceramics.webp', photo_alt='푸른 유약을 입힌 파도 모양 도자기 소품',
  venue_photo='/photos/igidae-craft-room.webp', venue_alt='부산의 작은 공방에 진열된 도자기와 엽서' WHERE id=3;
ALTER TABLE shop ALTER COLUMN photo_alt SET NOT NULL, ALTER COLUMN venue_photo SET NOT NULL, ALTER COLUMN venue_alt SET NOT NULL;
