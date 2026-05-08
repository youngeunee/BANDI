# Bandi 크롬 확장 프로그램

개발자 모드에서 불러올 수 있는 정적 Manifest V3 크롬 확장 프로그램입니다.

## 불러오기

1. 크롬에서 `chrome://extensions`를 엽니다.
2. 개발자 모드를 켭니다.
3. 압축해제된 확장 프로그램을 로드합니다.
4. `FE/extension` 폴더를 선택합니다.

## 로컬 테스트

Spring 서버가 실행 중이어야 합니다.

```text
POST http://localhost:8080/api/v1/jobs
body: { "url": "<현재 탭 URL>" }
```

Spring 주소가 다르면 팝업 또는 설정 페이지의 `스프링 API` 입력값을 변경하세요.
