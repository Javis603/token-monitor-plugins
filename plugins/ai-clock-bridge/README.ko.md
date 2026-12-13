# AI Clock Bridge

**AI Clock Bridge는 Windows 작업 표시줄 시계에 작은 로컬 상태 스냅샷을 내보내는 Token Monitor 백그라운드 플러그인입니다.** 작업 표시줄을 교체하거나 플로팅 창을 만들지 않고, Agent 원본 로그를 스캔하거나 네트워크 요청을 보내지 않습니다.

![AI 추정 속도를 표시하는 작업 표시줄 시계](docs/images/taskbar-weighted.png)

`~`는 최근 요청의 출력 토큰을 요청 지속 시간으로 가중한 추정치이며, 토큰별 실시간 속도나 병렬 요청의 전체 처리량이 아님을 뜻합니다.

Token Monitor **0.109.0**과 Windows 10/11 x64를 지원합니다. 플러그인을 설치하고 백그라운드 실행을 켠 다음, Windhawk에서 [`windhawk/taskbar-clock-ai-local.wh.cpp`](windhawk/taskbar-clock-ai-local.wh.cpp)를 로컬 mod로 만드세요. 일반적인 상태 파일은 `%APPDATA%\Token Monitor\plugin-data\ai-clock-bridge\ai-status.json`이며 시계에는 `AI ~%ai_tps%`를 사용할 수 있습니다.

플러그인은 오늘의 usage와 sessions 캐시만 조회하며 프롬프트, 응답, API 키, 세션 제목, 파일 경로를 상태 파일에 기록하지 않습니다. 현재 데이터 소스는 토큰별 스트리밍 카운터와 정규화된 병렬 합계를 제공하지 않으므로 실제 순간 속도로 표시하지 않습니다.

플러그인 원본 코드는 MIT, Windhawk 파생 소스는 GPL-3.0-only입니다. 자세한 내용은 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)를 참조하세요.

[변경 기록](CHANGELOG.ko.md) · [모든 플러그인](../../README.ko.md)
