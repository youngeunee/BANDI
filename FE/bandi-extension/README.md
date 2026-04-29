# BANDI

Bandi 서비스를 위한 크롬 익스텐션 초기 환경입니다.

## 크롬에 로드하는 방법 (개발자 모드)

1. Chrome 브라우저 주소창에 `chrome://extensions`를 입력합니다.
2. 우측 상단의 **개발자 모드** 토글을 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다** 버튼을 클릭합니다.
4. 이 `bandi-extension` 폴더를 선택합니다.
5. 확장 프로그램 목록에 **BANDI**이 나타나면 로드 완료입니다.

## 폴더 구조

```
bandi-extension/
├── manifest.json       # Manifest V3 설정
├── popup/              # 팝업 UI
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── content/            # Content Script
│   └── content.js
├── background/         # Service Worker
│   └── background.js
└── assets/
    └── icons/          # 아이콘 파일 위치
```
