# KSPO Ticket Practice Simulator

실제 티켓팅 사이트와 연결되지 않는 독립형 티켓팅 연습용 React/Vite 웹앱입니다.

## 주요 기능

- KSPO DOME 360도 좌석맵 기반 구역 선택
- 스탠딩 S1~S6: 구역당 1,000명
- 1층/2층 좌석 구역: 구역당 160석
- 총 좌석 14,320석 기준, 헬모드 대기열 컷 적용
- 5초 카운트다운 후 0초에서 짧은 대기 텀 뒤 예매 버튼 활성화
- 보안문자 7~8자리 입력 후 자동 이동
- 토롯코 없음 가정: 스탠딩 → 1층 → 2층 순으로 빠르게 눈밭 증가
- 이선좌 팝업 및 실시간 포도알 소멸
- 모바일 최적화: 구역 선택 후 해당 구역 포도알만 표시, sticky 상태창, 내부 스크롤, safe-area 반영
- 결과 등급, 기록 복사, 공유하기 기능

## 실행

```bash
npm install
npm run dev
```

## 배포

Vercel에서 GitHub 저장소를 Import하면 됩니다.

- Framework Preset: Vite
- Build Command: npm run build
- Output Directory: dist

## 주의

이 프로젝트는 실제 예매 사이트 자동화, 매크로, 대기열 우회, 보안문자 우회, 결제/로그인 자동화 기능을 포함하지 않습니다.
