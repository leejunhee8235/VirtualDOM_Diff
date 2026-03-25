# Virtual DOM / Diff Mini Page Editor

브라우저의 실제 DOM을 직접 읽어 Virtual DOM으로 변환하고, 사용자가 수정한 Draft Preview DOM과 비교(diff)한 뒤, 변경된 부분만 실제 DOM에 patch하는 교육용 Mini Page Editor입니다. React 없이 HTML, CSS, Vanilla JavaScript만으로 구현했고, 발표와 포트폴리오에서 모두 설명하기 쉽게 핵심 엔진과 UI 레이어를 분리했습니다.

## 1. 프로젝트 소개

이 프로젝트는 "React의 핵심 개념인 Virtual DOM / Diff / Patch / History"를 직접 구현하고 시각적으로 설명하기 위한 데모입니다. 초기 버전은 contenteditable 기반 실험기였고, 현재 버전은 실제 서비스처럼 보이는 Mini Page Editor UI로 확장했습니다.

핵심 목표는 다음과 같습니다.

- Virtual DOM, Diff, Patch, History를 직접 구현하고 설명할 수 있을 것
- form 기반 편집 UX를 통해 diff 5가지 핵심 케이스를 자연스럽게 재현할 것
- 발표에서 4분 안에 흐름을 보여 줄 수 있을 것

## 2. 현재 데모 컨셉

화면은 크게 네 부분으로 나뉩니다.

- `실제 영역 (Committed Page)`: 현재 확정된 실제 DOM
- `편집 영역 (Draft Editor)`: 사용자가 값을 수정하는 form UI
- `테스트 영역 (Draft Preview)`: Draft state를 기반으로 다시 렌더링된 DOM
- `변경 결과 (Patch Log)`: diff 결과로 계산된 patch list

즉, 사용자는 form을 수정하고, 오른쪽 Draft Preview를 보고, Patch 버튼으로 committed DOM에 변경을 반영합니다.

## 3. 핵심 개념 설명

### DOM

DOM(Document Object Model)은 브라우저가 HTML 문서를 트리 구조의 객체로 표현한 것입니다. 이 프로젝트에서는 `document`, `element`, `childNodes`, `attributes`를 직접 사용해 DOM을 읽고 조작합니다.

### Virtual DOM

Virtual DOM은 실제 DOM을 직접 비교하지 않고, DOM 구조를 JavaScript 객체 트리로 표현한 중간 계층입니다. 실제 DOM 대신 Virtual DOM끼리 먼저 비교해서 변경량을 계산한 뒤, 필요한 부분만 실제 DOM에 반영합니다.

### Diff

Diff는 이전 Virtual DOM과 새로운 Virtual DOM을 비교해 어떤 부분이 달라졌는지 patch list 배열로 만드는 단계입니다.

### Patch

Patch는 diff 결과를 실제 DOM에 반영하는 단계입니다. 전체를 다시 렌더링하지 않고, 필요한 노드만 추가/삭제/교체/텍스트 변경/속성 변경합니다.

### State History

Patch가 끝난 후 확정된 Virtual DOM 스냅샷을 history stack에 저장합니다. `undo / redo / reset`은 이 스냅샷을 기반으로 실제 영역, Draft Preview, form 값을 함께 복원합니다.

### Reflow / Repaint

- Reflow: 레이아웃이 다시 계산되는 과정
- Repaint: 레이아웃은 그대로지만 색상/배경 등 시각 요소를 다시 그리는 과정

실제 DOM 조작이 비싼 이유는 이런 브라우저 렌더링 비용 때문입니다. 그래서 이 프로젝트는 먼저 Virtual DOM을 비교하고, 필요한 patch만 실제 DOM에 적용합니다.

## 4. Mini Page Editor 동작 흐름

1. 페이지 로드 시 실제 영역의 DOM을 읽어 `Virtual DOM` 생성
2. 그 Virtual DOM을 기반으로 `draft state`를 만듦
3. draft state를 form input과 Draft Preview DOM에 동기화
4. 사용자가 Draft Editor form을 수정
5. Draft Preview DOM이 즉시 다시 렌더링
6. Patch 버튼 클릭
7. `committed VDOM`과 `draft preview VDOM`을 `diff()`로 비교
8. 생성된 patch list를 `patch()`로 실제 영역 DOM에만 적용
9. 새 committed VDOM을 history에 저장
10. Undo / Redo 시 committed snapshot을 다시 읽어 실제 영역 / form / Draft Preview를 함께 복원

## 5. Virtual DOM 자료구조

모든 노드는 아래 형식을 따릅니다.

```js
{
  type: "div" | "section" | "TEXT" | "ROOT",
  props: {
    class: "page-card",
    "data-highlighted": "true",
    nodeValue: "text node"
  },
  children: []
}
```

구조 설계 포인트:

- `ROOT`: top-level node가 여러 개여도 같은 diff 로직을 쓰기 위한 wrapper
- `TEXT`: 텍스트 노드도 element와 같은 인터페이스로 관리
- `props`: DOM attributes를 plain object로 저장
- `children`: 자식 노드 배열
- `path`: patch list에서 `[0, 1, 2]`처럼 위치 추적

## 6. Diff 알고리즘 5가지 핵심 케이스

이 프로젝트의 `diff()` 함수는 최소한 다음 케이스를 처리합니다.

### 1. ADD

기존에는 없고 새 Virtual DOM에만 있는 노드입니다.

```js
{ op: "ADD", path: [0, 2], parentPath: [0], index: 2, node: {...} }
```

### 2. REMOVE

이전 Virtual DOM에는 있었지만 새 Virtual DOM에는 없는 노드입니다.

```js
{ op: "REMOVE", path: [0, 1], parentPath: [0] }
```

### 3. REPLACE

같은 위치지만 노드 타입 자체가 달라진 경우입니다. 이 프로젝트에서는 `ul -> section` 변경으로 자연스럽게 재현됩니다.

```js
{ op: "REPLACE", path: [0, 2], oldType: "ul", newType: "section", node: {...} }
```

### 4. TEXT

텍스트 노드의 값이 달라진 경우입니다. 제목, 설명, 버튼 문구 수정으로 쉽게 재현됩니다.

```js
{ op: "TEXT", path: [0, 0, 1], oldValue: "A", newValue: "B" }
```

### 5. PROPS / CHILDREN

- `PROPS`: class, data-attribute, disabled, title 같은 속성 변화
- `CHILDREN`: 자식 수 변화가 있을 때 구조 요약용 patch

실제 DOM 반영은 `ADD / REMOVE / REPLACE / TEXT / PROPS`가 담당하고, `CHILDREN`은 로그 시각화를 위한 보조 정보입니다.

## 7. Patch 반영 방식

Patch 반영은 아래 순서로 진행됩니다.

1. `diff()`가 patch list 생성
2. `orderPatchesForApply()`가 적용 순서 정렬
3. `applySinglePatch()`가 patch 하나씩 실제 DOM에 반영
4. `highlightPatchedNodes()`가 변경 노드를 강조

적용 순서를 정렬한 이유:

- REMOVE는 깊은 노드부터 제거해야 index 밀림이 적음
- ADD는 부모가 준비된 뒤 순서대로 들어가야 안정적임
- TEXT / PROPS는 해당 노드만 직접 수정하면 됨

## 8. Draft Editor 구조

현재 UI는 아래와 같은 draft state를 중심으로 동작합니다.

```js
{
  eyebrow: "WEEK 3 LAB",
  title: "Build a Mini Page Editor",
  description: "...",
  features: ["...", "..."],
  ctaText: "Patch Workflow Locked",
  ctaDisabled: true,
  highlighted: false,
  featureBlockType: "list"
}
```

동작 방식:

- form input 변경
- `readDraftStateFromForm()`으로 draft state 생성
- `renderDraftPreviewFromState()`로 Draft Preview DOM 다시 렌더링
- Patch 시 `domContainerToVdom(draftPreview)`로 Virtual DOM 변환

즉, form은 단순 입력 도구이고 실제 diff 대상은 Draft Preview DOM입니다.

## 9. Undo / Redo 동작 원리

History는 확정된 committed Virtual DOM만 저장합니다.

```js
{
  stack: [vdom1, vdom2, vdom3],
  index: 1
}
```

동작 방식:

- `push(nextVdom)`: 현재 index 뒤의 미래 stack이 있으면 잘라낸 뒤 새 snapshot 저장
- `undo()`: index 감소 후 해당 snapshot 반환
- `redo()`: index 증가 후 해당 snapshot 반환
- `reset()`: 초기 snapshot 하나만 남기고 다시 시작

Undo / Redo 시에는 snapshot을 다시 DOM으로 렌더링한 뒤, 그 DOM을 다시 draft state로 역직렬화해서 form과 Draft Preview까지 함께 맞춥니다.

## 10. 발표용 데모 시나리오

### 시나리오 1. TEXT patch

- Title 입력 수정
- Patch 클릭
- Patch Log에서 `TEXT` 확인

### 시나리오 2. PROPS patch

- `Highlighted Style` 체크
- `CTA Disabled` 체크 변경
- Patch 클릭
- Patch Log에서 `PROPS` 확인

### 시나리오 3. ADD patch

- `Add Item` 클릭 후 feature 텍스트 입력
- Patch 클릭
- Patch Log에서 `ADD` 확인

### 시나리오 4. REMOVE patch

- feature 항목 `Delete`
- Patch 클릭
- Patch Log에서 `REMOVE` 확인

### 시나리오 5. REPLACE patch

- `Feature Block Type`을 `List -> Section`으로 변경
- Patch 클릭
- Patch Log에서 `REPLACE` 확인

### 시나리오 6. Undo / Redo

- 여러 번 patch 수행
- Undo / Redo 클릭
- 실제 영역, form, Draft Preview가 함께 이동하는지 확인

## 11. 내부 검증 테스트

UI 하단의 `내부 검증` 패널에서 다음 항목을 즉시 확인할 수 있습니다.

1. TEXT 변경 감지
2. PROPS 변경 감지
3. ADD 감지
4. REMOVE 감지
5. REPLACE 감지
6. 중첩 path 추적
7. CHILDREN 요약 생성
8. Undo 후 미래 history 제거
9. 빈 상태 처리

이 패널은 발표 메인 장면이 아니라, 핵심 엔진이 기본 케이스를 통과한다는 보조 증거입니다.

## 12. 한계점

- keyed diff를 구현하지 않았기 때문에 리스트 재정렬 최적화는 없습니다.
- 공백만 있는 text node는 정규화 과정에서 제거합니다.
- React의 batching, scheduler, fiber 구조는 포함하지 않았습니다.
- component abstraction이나 hook 시스템은 없습니다.

즉, 이 프로젝트는 React 전체 구현이 아니라 Virtual DOM / Diff / Patch / History의 핵심 원리를 설명하기 위한 교육용 구현입니다.

## 13. 실행 방법

1. 프로젝트 폴더를 연다
2. `index.html`을 브라우저에서 연다
3. Draft Editor form을 수정한다
4. Draft Preview를 확인한다
5. `Patch`, `Undo`, `Redo`, `Reset`으로 동작을 확인한다

## 14. 파일 구조

```txt
index.html
style.css
script.js
README.md
```

## 15. 핵심 함수 요약

- `domContainerToVdom()`: DOM container를 ROOT Virtual DOM으로 변환
- `vdomToDom()`: Virtual DOM을 실제 DOM으로 복원
- `diff()`: 이전 / 이후 Virtual DOM 비교
- `patch()`: patch list를 실제 DOM에 적용
- `updateProps()`: props 변경 적용
- `createHistoryManager()`: committed snapshot history 관리
- `readDraftStateFromForm()`: form 값을 draft state로 변환
- `renderDraftPreviewFromState()`: draft state를 Draft Preview DOM으로 렌더링
- `extractPageStateFromVdom()`: committed VDOM을 다시 form-friendly state로 역직렬화

## 16. 무엇을 왜 바꿨는가

- 기존 contenteditable 중심 테스트 영역을 제거하고 form 기반 Draft Editor로 바꿨습니다.
- diff / patch / history / Virtual DOM 엔진은 유지하고, UI 레이어만 Mini Page Editor 형태로 확장했습니다.
- 사용자가 "실제 페이지를 편집한다"는 느낌으로 TEXT / PROPS / ADD / REMOVE / REPLACE를 자연스럽게 만들 수 있게 했습니다.
- Undo / Redo 시 form 값과 Draft Preview까지 같이 움직이도록 만들어 발표 흐름이 더 자연스러워졌습니다.
