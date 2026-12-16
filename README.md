# HWPX 표 잘림 사전점검

신청서에 긴 답을 넣었더니 한글에서 표의 마지막 줄이 사라졌나요? HWPX 안의 표 설정과 글자 수를 읽고, 어느 표가 쪽 아래로 넘칠 수 있는지 알려 줍니다.

**[85행 표 두 개 비교하기](https://byungwoongyoo.github.io/hwpx-precheck/?demo=kordoc)** · [내 파일 검사하기](https://byungwoongyoo.github.io/hwpx-precheck/)

## 같은 표에서 마지막으로 보이는 행이 달라졌습니다

[Kordoc](https://github.com/chrisryugj/kordoc) 4.25.92로 제목 행 1개와 데이터 85행을 담은 표를 만들었습니다. 첫 파일에는 기본 설정인 ‘셀 단위로 나눔’을 그대로 두고, 복사본에서는 실험을 위해 `pageBreak` 값만 `CELL`에서 `NONE`으로 바꿨습니다.

| 시험 문서 | Kordoc 구조 검사 | 사전점검 | 한글 2024에서 PDF로 출력한 결과 |
|---|---|---|---|
| [85행 기본 설정](examples/hancom-2024/rows.hwpx) | 통과 | 경고 없음 | [3쪽에 85번까지 표시](examples/hancom-2024/rows.pdf) |
| [85행 나누지 않음](examples/hancom-2024/nosplit.hwpx) | 통과 | T2 | [2쪽에서 48번 행이 잘림](examples/hancom-2024/nosplit.pdf) |
| [서식에 짧은 답 입력](examples/hancom-2024/short.hwpx) | 통과 | 경고 없음 | [마지막 단어까지 표시](examples/hancom-2024/short.pdf) |
| [같은 칸에 긴 답 입력](examples/hancom-2024/filled.hwpx) | 통과 | T1 | [마지막 단어가 쪽 밖으로 밀림](examples/hancom-2024/filled.pdf) |

긴 답의 마지막 단어 `ENDMARK`는 PDF에서 텍스트로 추출할 수 있었지만 인쇄 영역 밖에 있었습니다. [검증 기록](examples/hancom-2024/checks.json)에 네 파일의 검사 결과와 SHA-256을 담았습니다.

## 브라우저에서 내 문서 확인하기

[검사 페이지](https://byungwoongyoo.github.io/hwpx-precheck/)에 `.hwpx` 파일을 끌어 놓으세요. 선택한 문서는 브라우저 안에서만 읽습니다. 예시 버튼을 누르면 사이트에서 해당 예시 파일을 가져옵니다. 인터넷 연결 없이 본인 파일을 검사하려면 내려받은 폴더의 `index.html`을 여세요.

## Kordoc으로 만들거나 수정할 때 검사하기

Node.js 22 이상과 Git이 필요합니다. 아래 명령으로 예제 네 개를 다시 만들어 검사합니다. 한글은 필요 없습니다.

```sh
git clone --branch v0.2.0 --depth 1 https://github.com/ByungwoongYoo/hwpx-precheck.git
cd hwpx-precheck
npm ci --ignore-scripts --omit=optional
npm run demo
```

```text
short | Kordoc: true | HWPX Precheck: clear | XML text: ENDMARK
filled | Kordoc: true | HWPX Precheck: T1 | XML text: ENDMARK
rows | Kordoc: true | HWPX Precheck: clear | XML text: CHECK-085
nosplit | Kordoc: true | HWPX Precheck: T2 | XML text: CHECK-085
```

`XML text`는 파일 안에서 찾은 마지막 단어입니다. 실제로 보이는 위치는 위의 PDF에서 확인할 수 있습니다.

### 파일 하나 검사하기

```sh
node bin/hwpx-precheck.cjs examples/hancom-2024/nosplit.hwpx --json
```

이 예제는 `review: true`와 `T2`를 반환하고 종료 코드 1로 끝납니다. JSON에는 Kordoc의 검사 결과, 표와 섹션 수, 경고 위치와 수정 방법이 들어갑니다.

### 새 문서 만들기와 기존 서식 채우기

```sh
node bin/hwpx-precheck.cjs examples/table.md --out generated.hwpx
node bin/hwpx-precheck.cjs examples/table.md --template "samples/01_짧은표_정상.hwpx" --out edited.hwpx
```

첫 명령은 Markdown을 새 HWPX로 변환합니다. 두 번째 명령은 원본 서식에 맞춰 편집한 Markdown을 적용합니다. `--out`을 생략하면 검사 결과만 출력합니다. 지정하면 경고가 있어도 새 파일을 저장하되 기존 파일은 덮어쓰지 않습니다.

| 종료 코드 | 뜻 |
|---|---|
| 0 | 검사한 항목에서 문제를 찾지 못함 |
| 1 | 표 설정, 문서 구조 또는 편집 결과 확인 필요 |
| 2 | 입력·저장 오류, 적용한 변경이 없거나 건너뛴 편집이 있어 작업 중단 |

서식을 수정한 뒤에는 저장할 내용과 요청한 편집이 일치하는지도 확인합니다. 미리보기 그림만 이전 상태로 남으면 안내를 출력합니다. `npm test`로 예제와 오류 처리 동작을 확인할 수 있습니다.

## 검사 범위와 한계

| 규칙 | 확인할 곳 |
|---|---|
| S1 | 머리 정보 파일(`header.xml`)이 없거나, 선언한 섹션과 실제 파일이 맞지 않는지 |
| T1 | ‘글자처럼 취급’한 표(`treatAsChar=1`)가 한 쪽에서 차지하는 높이 |
| T2 | 나눌 수 없는 표 전체(`pageBreak=NONE`)나 행 하나(`pageBreak=TABLE`)가 본문 영역보다 길어질 위험 |

사전점검은 한글의 인쇄 화면을 재현하지 않습니다. 높이 추정이 빗나가면 경고가 있는 표가 정상으로 보이거나 경고가 없는 표가 잘릴 수도 있습니다. 제출 전에는 한글에서 표 끝, 쪽수, 서명 위치를 직접 확인해 주세요.

## 맞춰 본 결과 (2026-11-25)

한글이 직접 저장한 공개 시험 파일([python-hwpx](https://github.com/airmang/python-hwpx) `tests/fixtures/hancom_saved`, 1,265개)에서, 한글이 저장한 표 크기를 실제 높이로 보고 비교했습니다.

| 규칙 | 대상 표 | 실제로 한 쪽보다 긴 표를 잡음 | 놓침 | 잘못 잡음 |
|---|---|---|---|---|
| T1 | 글자처럼 취급 2,368개 | 10 | 0 | 1 |
| T2 (나누지 않음) | 21개 | 1 | 0 | 2 |
| T2 (행 단위, 긴 행) | 77개 | 해당 사례 없음 | – | 0 |

python-hwpx·HwpForge 저장소의 공개 HWPX 1,454개 전체에서는 47개(3.2%)에 신호가 나왔습니다. 일부러 깨뜨린 시험 파일 3개는 읽지 못했다고 표시합니다.

## 한글에서 확인한 결과를 알려 주세요

검사 화면 아래에서 GitHub 이슈 작성 창을 열 수 있습니다. 경고별 개수와 파일 수, 직접 고른 항목과 메모가 초안에 들어갑니다. 파일 이름이나 본문은 자동으로 넣지 않습니다. 공개하기 전에 메모에 개인정보가 없는지 확인해 주세요.

## 라이선스

유병웅 (Woong Works) · [MIT](LICENSE)

예시 PDF에 사용한 함초롬바탕의 저작권은 한글과컴퓨터에 있습니다. 한컴오피스·한글은 한글과컴퓨터의 상표입니다. 이 프로젝트는 한글과컴퓨터와 독립적으로 운영합니다.
