# Task Speeds & Pure-White Bubble

Codex와 Antigravity의 작업 평균 출력 속도(tok/s)를 측정하고, Token Monitor 플로팅 버블 또는 트레이에서 최근 활성 도구 아이콘과 실시간 컨텍스트 사용량 링을 표시하며, Antigravity 세션 목록에 서브에이전트 역할 이름을 보여줍니다.

## 호환성 및 설치

- **Token Monitor**: `>=0.81.0` (Linux x64의 Token Monitor `0.100.0`에서 수동 테스트 완료).
- **플랫폼**: Linux x64에서 검증됨. macOS 및 Windows 표준 데이터 경로도 코드에서 처리하지만 해당 플랫폼에서는 아직 수동 검증되지 않았습니다.
- **대상 도구**: 같은 컴퓨터의 로컬 Codex(`~/.codex` 또는 `$CODEX_HOME`) 및 Antigravity(`~/.gemini/antigravity` / `~/.gemini/antigravity-ide`) 데이터를 읽습니다. 별도 Node.js 설치가 필요하지 않습니다.

**설정 → 플러그인 → 파일에서 설치**에서 전체 플러그인 폴더 또는 `.tmplugin` 파일을 가져와 경고를 검토한 뒤 활성화하세요.

## 보기 및 위젯

- **Task speeds** (`page`, `home`, 기본 제안: `page`): 현재 작업, 현재 대화, 전체 대화의 평균 출력 속도(`출력 토큰 ÷ 실행 시간`, 도구 대기 포함·사용자 유휴 시간 제외)와 모델별 필터를 제공하며, 패널 내부 Linux `<select>` 드롭다운의 다크 테마 대비 보정을 포함합니다.
- **Active App Icon (White)** (`tray`): 최근 로컬 활동에 따라 Codex와 Antigravity 흰색 배지 아이콘을 자동 전환합니다.
- **Active Context Usage** (`tray`): 활성 메인 대화의 컨텍스트 창 사용률 링과 `사용량/한도` 표시를 실시간으로 제공합니다(`≥70%` 노란색 주의, `≥85%` 빨간색 경고 색상 전환, 서브에이전트 제외).
- **Codex Task Speed (White)**, **Antigravity Task Speed (White)**, **Codex + Antigravity Speed (White)** (`tray`): 트레이 및 플로팅 버블용 흰색 속도 표시 위젯입니다.
- **Antigravity Subagent Names** (`main.session.content`, `decorate`): Antigravity 서브에이전트 세션에 기록된 역할 이름을 표시합니다.

## 설정

- **Auto-switch Floating Bubble layout** (기본값: 꺼짐): 켜면 백엔드가 최근 활성 도구(Antigravity 또는 Codex)에 맞춰 Token Monitor의 사용자 지정 플로팅 버블을 **활성 도구 아이콘 + 할당량 · 실시간 컨텍스트 링 · 실시간 출력 속도**의 3단 레이아웃으로 자동 전환합니다.

UI는 영어, 중국어 번체, 중국어 간체를 지원하며 그 외 언어에서는 영어를 사용합니다.

## 데이터 및 실행

이 플러그인은 로컬 OS 사용자 권한으로 실행되며 **네트워크 요청을 전혀 보내지 않습니다**.

- **읽기 전용 로컬 파일**: Token Monitor의 `session-usage-archive.sqlite`, Codex의 세션/SQLite 데이터(`~/.codex` 또는 `$CODEX_HOME`), Antigravity의 대화/요약 DB 및 모델 카탈로그(`~/.gemini/antigravity`, `~/.gemini/antigravity-ide`, `~/.antigravity`).
- **로컬 쓰기**: 플러그인 전용 `dataDirectory`에 `active-client-state.json`을 저장하며, **Auto-switch Floating Bubble layout**을 명시적으로 켠 경우에만 호스트 `app.updateSettings`를 통해 플로팅 버블 설정을 갱신합니다.

## 라이선스 및 유지관리

Elexs126이 유지관리하는 커뮤니티 플러그인이며 **OpenAI Codex 또는 Google Antigravity 공식 제품이 아닙니다**. 원본 코드와 문서는 [MIT](LICENSE) 라이선스를 따르며, 서드파티 상표 안내는 [SOURCE-NOTICE.md](SOURCE-NOTICE.md)를 참고하세요.

[변경 기록](CHANGELOG.ko.md) · [전체 플러그인](../../README.ko.md)
