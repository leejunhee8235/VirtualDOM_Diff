/**
 * Virtual DOM / Diff Mini Page Editor
 *
 * 이 파일은 "기존 Virtual DOM 엔진은 유지하고, 그 위에 Mini Page Editor UI를 올린다"는 목표로 구성되어 있습니다.
 *
 * 구성 순서:
 * 1. DOM <-> Virtual DOM 변환 함수
 * 2. Diff 알고리즘
 * 3. Patch 적용 함수
 * 4. History(Undo / Redo) 관리자
 * 5. Draft state / Form / Preview 동기화 함수
 * 6. Patch Log / Internal Test / 보조 시나리오 UI
 *
 * 핵심 설계 포인트:
 * - 기존 diff / patch / history / domToVdom / vdomToDom 엔진은 그대로 재사용합니다.
 * - 사용자는 form 기반 Draft Editor를 수정하고, Draft Preview DOM이 즉시 다시 렌더링됩니다.
 * - Patch 시점에는 Draft Preview DOM을 다시 Virtual DOM으로 변환해서 committed Virtual DOM과 비교합니다.
 * - Undo / Redo / Reset은 committed history 기준으로 동작하며, form 값과 Draft Preview도 함께 동기화됩니다.
 */

(() => {
  const TEXT_NODE_TYPE = "TEXT";
  const ROOT_NODE_TYPE = "ROOT";

  const realDomRoot = document.getElementById("real-dom-root");
  const draftPreview = document.getElementById("draft-preview");
  const draftForm = document.getElementById("draft-form");
  const featureListEditor = document.getElementById("feature-list-editor");
  const addFeatureButton = document.getElementById("add-feature-button");
  const patchButton = document.getElementById("patch-button");
  const undoButton = document.getElementById("undo-button");
  const redoButton = document.getElementById("redo-button");
  const resetButton = document.getElementById("reset-button");
  const historyBadge = document.getElementById("history-badge");
  const historyIndexText = document.getElementById("history-index-text");
  const committedNodeCount = document.getElementById("committed-node-count");
  const previewNodeCount = document.getElementById("preview-node-count");
  const lastPatchCount = document.getElementById("last-patch-count");
  const patchLog = document.getElementById("patch-log");
  const logSummary = document.getElementById("log-summary");
  const statusMessage = document.getElementById("status-message");
  const testReport = document.getElementById("test-report");
  const scenarioButtons = Array.from(document.querySelectorAll(".scenario-button"));

  const eyebrowField = document.getElementById("field-eyebrow");
  const titleField = document.getElementById("field-title");
  const descriptionField = document.getElementById("field-description");
  const ctaTextField = document.getElementById("field-cta-text");
  const ctaDisabledField = document.getElementById("field-cta-disabled");
  const highlightedField = document.getElementById("field-highlighted");
  const blockTypeField = document.getElementById("field-block-type");

  let historyManager = null;
  let initialVdom = null;
  let draftState = null;

  function isIgnorableTextNode(node) {
    return node.nodeType === Node.TEXT_NODE && node.nodeValue.trim() === "";
  }

  function getElementProps(element) {
    return Array.from(element.attributes).reduce((props, attribute) => {
      props[attribute.name] = attribute.value;
      return props;
    }, {});
  }

  function domNodeToVdom(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return {
        type: TEXT_NODE_TYPE,
        props: { nodeValue: node.nodeValue },
        children: [],
      };
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }

    const children = getRelevantChildNodes(node)
      .map(domNodeToVdom)
      .filter(Boolean);

    return {
      type: node.tagName.toLowerCase(),
      props: getElementProps(node),
      children,
    };
  }

  function domContainerToVdom(container) {
    const sourceNodes = getContainerSourceNodes(container);

    return {
      type: ROOT_NODE_TYPE,
      props: {},
      children: sourceNodes.map(domNodeToVdom).filter(Boolean),
    };
  }

  function getContainerSourceNodes(container) {
    const nodes = getRelevantChildNodes(container);

    if (
      container.isContentEditable &&
      nodes.length === 1 &&
      nodes[0].nodeType === Node.ELEMENT_NODE &&
      nodes[0].tagName === "BR"
    ) {
      return [];
    }

    return nodes;
  }

  function htmlStringToVdom(html) {
    const template = document.createElement("template");
    template.innerHTML = html;

    return {
      type: ROOT_NODE_TYPE,
      props: {},
      children: getRelevantChildNodes(template.content)
        .map(domNodeToVdom)
        .filter(Boolean),
    };
  }

  function vdomToDom(vnode) {
    if (vnode.type === ROOT_NODE_TYPE) {
      const fragment = document.createDocumentFragment();
      vnode.children.forEach((child) => {
        fragment.appendChild(vdomToDom(child));
      });
      return fragment;
    }

    if (vnode.type === TEXT_NODE_TYPE) {
      return document.createTextNode(vnode.props.nodeValue || "");
    }

    const element = document.createElement(vnode.type);
    applyPropsToElement(element, vnode.props);

    vnode.children.forEach((child) => {
      element.appendChild(vdomToDom(child));
    });

    return element;
  }

  function renderVdomToContainer(container, vdom) {
    container.innerHTML = "";
    container.appendChild(vdomToDom(vdom));
  }

  function getRelevantChildNodes(parent) {
    return Array.from(parent.childNodes).filter((node) => !isIgnorableTextNode(node));
  }

  function applyPropsToElement(element, props) {
    Object.entries(props).forEach(([name, value]) => {
      setDomAttribute(element, name, value);
    });
  }

  function setDomAttribute(element, name, value) {
    if (value === false || value === null || value === undefined) {
      element.removeAttribute(name);
      return;
    }

    if (value === true) {
      element.setAttribute(name, "");
      return;
    }

    element.setAttribute(name, String(value));
  }

  function cloneVdom(vdom) {
    return JSON.parse(JSON.stringify(vdom));
  }

  function diffProps(oldProps, newProps) {
    const allKeys = new Set([...Object.keys(oldProps), ...Object.keys(newProps)]);
    const changes = {};

    allKeys.forEach((key) => {
      const oldValue = oldProps[key];
      const newValue = newProps[key];

      if (oldValue !== newValue) {
        changes[key] = {
          oldValue: oldValue === undefined ? null : oldValue,
          newValue: newValue === undefined ? null : newValue,
        };
      }
    });

    return Object.keys(changes).length > 0 ? changes : null;
  }

  function diff(oldNode, newNode, path = []) {
    const patches = [];

    if (!oldNode && !newNode) {
      return patches;
    }

    if (!oldNode && newNode) {
      patches.push({
        op: "ADD",
        path,
        parentPath: path.slice(0, -1),
        index: path[path.length - 1] ?? 0,
        node: cloneVdom(newNode),
      });
      return patches;
    }

    if (oldNode && !newNode) {
      patches.push({
        op: "REMOVE",
        path,
        parentPath: path.slice(0, -1),
        oldType: oldNode.type,
      });
      return patches;
    }

    if (oldNode.type !== newNode.type) {
      patches.push({
        op: "REPLACE",
        path,
        oldType: oldNode.type,
        newType: newNode.type,
        node: cloneVdom(newNode),
      });
      return patches;
    }

    if (oldNode.type === TEXT_NODE_TYPE && newNode.type === TEXT_NODE_TYPE) {
      if (oldNode.props.nodeValue !== newNode.props.nodeValue) {
        patches.push({
          op: "TEXT",
          path,
          oldValue: oldNode.props.nodeValue,
          newValue: newNode.props.nodeValue,
        });
      }
      return patches;
    }

    const propChanges = diffProps(oldNode.props, newNode.props);
    if (propChanges) {
      patches.push({
        op: "PROPS",
        path,
        changes: propChanges,
      });
    }

    if (oldNode.children.length !== newNode.children.length) {
      patches.push({
        op: "CHILDREN",
        path,
        oldCount: oldNode.children.length,
        newCount: newNode.children.length,
      });
    }

    const maxLength = Math.max(oldNode.children.length, newNode.children.length);
    for (let index = 0; index < maxLength; index += 1) {
      patches.push(...diff(oldNode.children[index], newNode.children[index], [...path, index]));
    }

    return patches;
  }

  function orderPatchesForApply(patches) {
    const groups = {
      children: [],
      remove: [],
      replace: [],
      text: [],
      props: [],
      add: [],
    };

    patches.forEach((patchItem) => {
      if (patchItem.op === "CHILDREN") groups.children.push(patchItem);
      if (patchItem.op === "REMOVE") groups.remove.push(patchItem);
      if (patchItem.op === "REPLACE") groups.replace.push(patchItem);
      if (patchItem.op === "TEXT") groups.text.push(patchItem);
      if (patchItem.op === "PROPS") groups.props.push(patchItem);
      if (patchItem.op === "ADD") groups.add.push(patchItem);
    });

    groups.children.sort(comparePatchPathAscending);
    groups.replace.sort(comparePatchPathAscending);
    groups.text.sort(comparePatchPathAscending);
    groups.props.sort(comparePatchPathAscending);
    groups.add.sort(comparePatchPathAscending);
    groups.remove.sort(comparePatchPathDescending);

    return [
      ...groups.children,
      ...groups.remove,
      ...groups.replace,
      ...groups.text,
      ...groups.props,
      ...groups.add,
    ];
  }

  function comparePatchPathAscending(a, b) {
    return comparePaths(a.path, b.path);
  }

  function comparePatchPathDescending(a, b) {
    return comparePaths(b.path, a.path);
  }

  function comparePaths(a, b) {
    if (a.length !== b.length) {
      return a.length - b.length;
    }

    for (let index = 0; index < a.length; index += 1) {
      if (a[index] !== b[index]) {
        return a[index] - b[index];
      }
    }

    return 0;
  }

  function getNodeByPath(container, path) {
    let currentNode = container;

    for (const index of path) {
      if (!currentNode) {
        return null;
      }

      const children = getRelevantChildNodes(currentNode);
      currentNode = children[index] || null;
    }

    return currentNode;
  }

  function updateProps(element, propChanges) {
    Object.entries(propChanges).forEach(([name, change]) => {
      if (change.newValue === null) {
        element.removeAttribute(name);
      } else {
        setDomAttribute(element, name, change.newValue);
      }
    });
  }

  function applySinglePatch(container, patchItem) {
    if (patchItem.op === "CHILDREN") {
      return;
    }

    if (patchItem.op === "REMOVE") {
      const targetNode = getNodeByPath(container, patchItem.path);
      if (targetNode) {
        targetNode.remove();
      }
      return;
    }

    if (patchItem.op === "REPLACE") {
      const targetNode = getNodeByPath(container, patchItem.path);
      if (targetNode) {
        targetNode.replaceWith(vdomToDom(patchItem.node));
      }
      return;
    }

    if (patchItem.op === "TEXT") {
      const targetNode = getNodeByPath(container, patchItem.path);
      if (targetNode && targetNode.nodeType === Node.TEXT_NODE) {
        targetNode.nodeValue = patchItem.newValue;
      }
      return;
    }

    if (patchItem.op === "PROPS") {
      const targetNode = getNodeByPath(container, patchItem.path);
      if (targetNode && targetNode.nodeType === Node.ELEMENT_NODE) {
        updateProps(targetNode, patchItem.changes);
      }
      return;
    }

    if (patchItem.op === "ADD") {
      const parentNode = getNodeByPath(container, patchItem.parentPath);
      if (!parentNode) {
        return;
      }

      const siblings = getRelevantChildNodes(parentNode);
      const referenceNode = siblings[patchItem.index] || null;
      parentNode.insertBefore(vdomToDom(patchItem.node), referenceNode);
    }
  }

  function applyPatchList(container, patches) {
    const orderedPatches = orderPatchesForApply(patches);

    orderedPatches.forEach((patchItem) => {
      applySinglePatch(container, patchItem);
    });

    return orderedPatches;
  }

  function patch(container, patches) {
    return applyPatchList(container, patches);
  }

  function highlightPatchedNodes(container, patches) {
    const uniqueTargets = new Set();

    patches.forEach((patchItem) => {
      let target = null;

      if (patchItem.op === "REMOVE") {
        target = getNodeByPath(container, patchItem.parentPath);
      } else {
        target = getNodeByPath(container, patchItem.path);
      }

      if (!target) {
        return;
      }

      if (target.nodeType === Node.TEXT_NODE) {
        target = target.parentElement;
      }

      if (target && target.nodeType === Node.ELEMENT_NODE) {
        uniqueTargets.add(target);
      }
    });

    uniqueTargets.forEach((element) => {
      element.classList.remove("patched-flash");
      void element.offsetWidth;
      element.classList.add("patched-flash");
      window.setTimeout(() => {
        element.classList.remove("patched-flash");
      }, 1300);
    });
  }

  function createHistoryManager(initialState) {
    const state = {
      stack: [cloneVdom(initialState)],
      index: 0,
    };

    return {
      getCurrent() {
        return cloneVdom(state.stack[state.index]);
      },
      getIndex() {
        return state.index;
      },
      getSize() {
        return state.stack.length;
      },
      canUndo() {
        return state.index > 0;
      },
      canRedo() {
        return state.index < state.stack.length - 1;
      },
      push(nextState) {
        if (state.index < state.stack.length - 1) {
          state.stack = state.stack.slice(0, state.index + 1);
        }

        state.stack.push(cloneVdom(nextState));
        state.index = state.stack.length - 1;
        return this.getCurrent();
      },
      undo() {
        if (this.canUndo()) {
          state.index -= 1;
        }
        return this.getCurrent();
      },
      redo() {
        if (this.canRedo()) {
          state.index += 1;
        }
        return this.getCurrent();
      },
      reset(nextInitialState) {
        state.stack = [cloneVdom(nextInitialState)];
        state.index = 0;
        return this.getCurrent();
      },
    };
  }

  function countNodes(vnode) {
    if (!vnode) {
      return 0;
    }

    if (vnode.type === ROOT_NODE_TYPE) {
      return vnode.children.reduce((sum, child) => sum + countNodes(child), 0);
    }

    return 1 + vnode.children.reduce((sum, child) => sum + countNodes(child), 0);
  }

  function formatPath(path) {
    return path.length === 0 ? "root" : `root > ${path.join(" > ")}`;
  }

  function summarizePatch(patchItem) {
    if (patchItem.op === "ADD") {
      return `${patchItem.node.type} 노드를 index ${patchItem.index} 위치에 추가합니다.`;
    }

    if (patchItem.op === "REMOVE") {
      return `${patchItem.oldType} 노드를 제거합니다.`;
    }

    if (patchItem.op === "REPLACE") {
      return `${patchItem.oldType} 노드를 ${patchItem.newType} 노드로 교체합니다.`;
    }

    if (patchItem.op === "TEXT") {
      return `텍스트를 "${patchItem.oldValue}" -> "${patchItem.newValue}" 로 변경합니다.`;
    }

    if (patchItem.op === "PROPS") {
      return `속성 변화: ${Object.keys(patchItem.changes).join(", ")}`;
    }

    if (patchItem.op === "CHILDREN") {
      return `자식 수 변화: ${patchItem.oldCount} -> ${patchItem.newCount}`;
    }

    return "알 수 없는 patch";
  }

  function escapeHtml(text) {
    return String(text)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }

  function escapeAttribute(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll('"', "&quot;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }

  function renderPatchLog(patches, summaryText) {
    patchLog.innerHTML = "";
    logSummary.textContent = summaryText;

    if (patches.length === 0) {
      const emptyItem = document.createElement("div");
      emptyItem.className = "log-item";
      emptyItem.innerHTML = `
        <div class="log-item__head">
          <strong>변경 없음</strong>
        </div>
        <p class="log-description">현재 committed Virtual DOM과 Draft Preview DOM이 동일합니다.</p>
      `;
      patchLog.appendChild(emptyItem);
      return;
    }

    patches.forEach((patchItem) => {
      const item = document.createElement("article");
      item.className = "log-item";
      item.innerHTML = `
        <div class="log-item__head">
          <span class="log-badge" data-op="${patchItem.op}">${patchItem.op}</span>
          <strong>${summarizePatch(patchItem)}</strong>
        </div>
        <p class="log-path">${formatPath(patchItem.path)}</p>
        <p class="log-description"><code>${escapeHtml(JSON.stringify(patchItem))}</code></p>
      `;
      patchLog.appendChild(item);
    });
  }

  function setStatus(message) {
    statusMessage.textContent = message;
  }

  function normalizeDraftState(rawState) {
    return {
      eyebrow: String(rawState?.eyebrow ?? ""),
      title: String(rawState?.title ?? ""),
      description: String(rawState?.description ?? ""),
      features: Array.isArray(rawState?.features)
        ? rawState.features.map((item) => String(item ?? ""))
        : [],
      ctaText: String(rawState?.ctaText ?? ""),
      ctaDisabled: Boolean(rawState?.ctaDisabled),
      highlighted: Boolean(rawState?.highlighted),
      featureBlockType: rawState?.featureBlockType === "section" ? "section" : "list",
    };
  }

  function getRenderableFeatures(features) {
    return features
      .map((item) => item.trim())
      .filter(Boolean);
  }

  function readDraftStateFromForm() {
    const featureInputs = Array.from(featureListEditor.querySelectorAll('input[name="feature-item"]'));

    return normalizeDraftState({
      eyebrow: eyebrowField.value,
      title: titleField.value,
      description: descriptionField.value,
      features: featureInputs.map((input) => input.value),
      ctaText: ctaTextField.value,
      ctaDisabled: ctaDisabledField.checked,
      highlighted: highlightedField.checked,
      featureBlockType: blockTypeField.value,
    });
  }

  function syncFormWithDraftState(state) {
    eyebrowField.value = state.eyebrow;
    titleField.value = state.title;
    descriptionField.value = state.description;
    ctaTextField.value = state.ctaText;
    ctaDisabledField.checked = state.ctaDisabled;
    highlightedField.checked = state.highlighted;
    blockTypeField.value = state.featureBlockType;
    renderFeatureFieldList(state.features);
  }

  function renderFeatureFieldList(features) {
    featureListEditor.innerHTML = "";

    if (features.length === 0) {
      const empty = document.createElement("div");
      empty.className = "feature-empty";
      empty.textContent = "현재 feature 항목이 없습니다. Add Item으로 새 항목을 추가할 수 있습니다.";
      featureListEditor.appendChild(empty);
      return;
    }

    features.forEach((feature, index) => {
      const row = document.createElement("div");
      row.className = "feature-row";
      row.innerHTML = `
        <input
          type="text"
          name="feature-item"
          data-index="${index}"
          value="${escapeAttribute(feature)}"
          placeholder="Feature item ${index + 1}"
        />
        <button class="feature-remove-button" type="button" data-action="remove-feature" data-index="${index}" aria-label="Delete feature ${index + 1}">
          Delete
        </button>
      `;
      featureListEditor.appendChild(row);
    });
  }

  function createPageCardFromState(state) {
    const safeState = normalizeDraftState(state);
    const featureItems = getRenderableFeatures(safeState.features);

    const card = document.createElement("article");
    card.className = "page-card";
    card.setAttribute("data-topic", safeState.featureBlockType === "section" ? "feature-section" : "feature-list");
    card.setAttribute("data-highlighted", String(safeState.highlighted));

    if (safeState.highlighted) {
      card.classList.add("is-highlighted");
    }

    const header = document.createElement("header");
    header.className = "page-card__header";

    const eyebrow = document.createElement("p");
    eyebrow.className = "eyebrow";
    eyebrow.textContent = safeState.eyebrow;

    const title = document.createElement("h2");
    title.className = "page-title";
    title.textContent = safeState.title;

    header.append(eyebrow, title);

    const description = document.createElement("p");
    description.className = "page-description";
    description.textContent = safeState.description;

    const featureBlock = createFeatureBlock(safeState.featureBlockType, featureItems);
    const actions = document.createElement("div");
    actions.className = "page-actions";

    const ctaButton = document.createElement("button");
    ctaButton.className = "page-cta";
    ctaButton.type = "button";
    ctaButton.textContent = safeState.ctaText;
    ctaButton.title = safeState.ctaDisabled
      ? "This CTA is disabled in the committed page"
      : "This CTA is ready to trigger the next action";

    if (safeState.ctaDisabled) {
      ctaButton.disabled = true;
    }

    actions.appendChild(ctaButton);
    card.append(header, description, featureBlock, actions);

    return card;
  }

  function createFeatureBlock(featureBlockType, features) {
    if (featureBlockType === "section") {
      const section = document.createElement("section");
      section.className = "feature-panel";
      const copy = document.createElement("div");
      copy.className = "feature-panel__copy";

      features.forEach((feature) => {
        const item = document.createElement("p");
        item.className = "feature-panel__item";
        item.textContent = feature;
        copy.appendChild(item);
      });

      section.appendChild(copy);
      return section;
    }

    const list = document.createElement("ul");
    list.className = "feature-list";

    features.forEach((feature) => {
      const item = document.createElement("li");
      item.textContent = feature;
      list.appendChild(item);
    });

    return list;
  }

  function renderDraftPreviewFromState(state) {
    draftPreview.innerHTML = "";
    draftPreview.appendChild(createPageCardFromState(state));
  }

  function extractPageStateFromContainer(container) {
    const pageCard = container.querySelector(".page-card");

    if (!pageCard) {
      return normalizeDraftState({
        eyebrow: "",
        title: "",
        description: "",
        features: [],
        ctaText: "",
        ctaDisabled: false,
        highlighted: false,
        featureBlockType: "list",
      });
    }

    const featureBlockType = pageCard.querySelector(".feature-panel") ? "section" : "list";
    const featureSelector = featureBlockType === "section" ? ".feature-panel__item" : ".feature-list li";
    const features = Array.from(pageCard.querySelectorAll(featureSelector)).map((item) => item.textContent.trim());
    const ctaButton = pageCard.querySelector(".page-cta");

    return normalizeDraftState({
      eyebrow: pageCard.querySelector(".eyebrow")?.textContent ?? "",
      title: pageCard.querySelector(".page-title")?.textContent ?? "",
      description: pageCard.querySelector(".page-description")?.textContent ?? "",
      features,
      ctaText: ctaButton?.textContent ?? "",
      ctaDisabled: Boolean(ctaButton?.hasAttribute("disabled")),
      highlighted:
        pageCard.classList.contains("is-highlighted") ||
        pageCard.getAttribute("data-highlighted") === "true",
      featureBlockType,
    });
  }

  function extractPageStateFromVdom(vdom) {
    const tempContainer = document.createElement("div");
    renderVdomToContainer(tempContainer, vdom);
    return extractPageStateFromContainer(tempContainer);
  }

  function applyDraftState(nextState, { syncForm = false, message = null } = {}) {
    draftState = normalizeDraftState(nextState);

    if (syncForm) {
      syncFormWithDraftState(draftState);
    }

    renderDraftPreviewFromState(draftState);
    refreshUiState();

    if (message) {
      setStatus(message);
    }
  }

  function updateDraftStateFromForm(message) {
    applyDraftState(readDraftStateFromForm(), { syncForm: false, message });
  }

  function syncPanelsToVdom(vdom, message) {
    renderVdomToContainer(realDomRoot, vdom);
    applyDraftState(extractPageStateFromVdom(vdom), { syncForm: true, message });
    lastPatchCount.textContent = "0";
    renderPatchLog([], message);
  }

  function refreshUiState() {
    const committedVdom = historyManager.getCurrent();
    const previewVdom = domContainerToVdom(draftPreview);

    committedNodeCount.textContent = String(countNodes(committedVdom));
    previewNodeCount.textContent = String(countNodes(previewVdom));
    historyIndexText.textContent = `${historyManager.getIndex()} / ${historyManager.getSize() - 1}`;
    historyBadge.textContent = `History ${historyManager.getIndex() + 1} / ${historyManager.getSize()}`;
    undoButton.disabled = !historyManager.canUndo();
    redoButton.disabled = !historyManager.canRedo();
  }

  function handlePatch() {
    const committedVdom = historyManager.getCurrent();
    const candidateVdom = domContainerToVdom(draftPreview);
    const patches = diff(committedVdom, candidateVdom);

    if (patches.length === 0) {
      lastPatchCount.textContent = "0";
      renderPatchLog([], "Patch 결과: 변경 없음");
      setStatus("Draft Preview와 committed page가 이미 동일합니다.");
      refreshUiState();
      return;
    }

    const appliedPatches = patch(realDomRoot, patches);
    historyManager.push(candidateVdom);
    applyDraftState(extractPageStateFromVdom(candidateVdom), { syncForm: true });

    lastPatchCount.textContent = String(appliedPatches.length);
    renderPatchLog(appliedPatches, `Patch 완료: ${appliedPatches.length}개의 patch를 순서대로 적용했습니다.`);
    highlightPatchedNodes(realDomRoot, appliedPatches);
    refreshUiState();
    setStatus("Draft Preview DOM을 Virtual DOM으로 변환한 뒤 diff / patch를 적용하고, 새 committed snapshot을 history에 저장했습니다.");
  }

  function handleUndo() {
    const restoredVdom = historyManager.undo();
    syncPanelsToVdom(restoredVdom, `Undo 완료: history index ${historyManager.getIndex()} 상태로 이동했습니다.`);
  }

  function handleRedo() {
    const restoredVdom = historyManager.redo();
    syncPanelsToVdom(restoredVdom, `Redo 완료: history index ${historyManager.getIndex()} 상태로 이동했습니다.`);
  }

  function handleReset() {
    historyManager.reset(initialVdom);
    syncPanelsToVdom(historyManager.getCurrent(), "초기 샘플 상태로 Reset했습니다.");
  }

  function handleAddFeature() {
    const nextState = readDraftStateFromForm();
    nextState.features.push("");
    applyDraftState(nextState, {
      syncForm: true,
      message: "빈 feature 항목을 추가했습니다. 내용을 입력하면 Draft Preview가 즉시 갱신됩니다.",
    });

    const inputs = featureListEditor.querySelectorAll('input[name="feature-item"]');
    const lastInput = inputs[inputs.length - 1];
    if (lastInput) {
      lastInput.focus();
    }
  }

  function handleRemoveFeature(index) {
    const nextState = readDraftStateFromForm();
    nextState.features.splice(index, 1);
    applyDraftState(nextState, {
      syncForm: true,
      message: "feature 항목을 제거했습니다. Patch를 누르면 REMOVE diff를 확인할 수 있습니다.",
    });
  }

  function runScenario(name) {
    const nextState = readDraftStateFromForm();

    if (name === "text-change") {
      nextState.title = "Track only the changed DOM branches";
      nextState.description = "Editing the title and description creates TEXT patches without replacing the whole page.";
    }

    if (name === "props-change") {
      nextState.highlighted = !nextState.highlighted;
      nextState.ctaDisabled = !nextState.ctaDisabled;
      nextState.ctaText = nextState.ctaDisabled ? "Patch Workflow Locked" : "Patch Workflow Ready";
    }

    if (name === "add-node") {
      nextState.features.push("New feature item added from the quick diff tool.");
    }

    if (name === "remove-node") {
      if (nextState.features.length > 0) {
        nextState.features.pop();
      }
    }

    if (name === "replace-node") {
      nextState.featureBlockType = nextState.featureBlockType === "list" ? "section" : "list";
    }

    applyDraftState(nextState, {
      syncForm: true,
      message: `보조 테스트 도구 "${name}"를 Draft Editor에 반영했습니다. 이제 Patch로 diff / patch를 확인하세요.`,
    });
  }

  function runInternalTests() {
    const text = (value) => ({
      type: TEXT_NODE_TYPE,
      props: { nodeValue: value },
      children: [],
    });

    const el = (type, props = {}, children = []) => ({
      type,
      props,
      children,
    });

    const root = (...children) => ({
      type: ROOT_NODE_TYPE,
      props: {},
      children,
    });

    const tests = [];

    const textPatches = diff(root(el("p", {}, [text("A")])), root(el("p", {}, [text("B")]))); 
    tests.push({
      name: "TEXT 변경 감지",
      passed: textPatches.some((patchItem) => patchItem.op === "TEXT" && patchItem.path.join(",") === "0,0"),
      detail: "텍스트 노드 변경 시 TEXT patch가 생성되는지 확인",
    });

    const propsPatches = diff(root(el("button", { disabled: "" })), root(el("button", { title: "ready" })));
    tests.push({
      name: "PROPS 변경 감지",
      passed: propsPatches.some((patchItem) => patchItem.op === "PROPS"),
      detail: "속성 추가/삭제/변경을 props diff가 감지하는지 확인",
    });

    const addPatches = diff(root(el("ul", {}, [])), root(el("ul", {}, [el("li", {}, [text("item")])])));
    tests.push({
      name: "ADD 감지",
      passed: addPatches.some((patchItem) => patchItem.op === "ADD" && patchItem.path.join(",") === "0,0"),
      detail: "새 자식 노드가 생기면 ADD patch가 생성되는지 확인",
    });

    const removePatches = diff(root(el("ul", {}, [el("li", {}, [text("item")])])), root(el("ul", {}, [])));
    tests.push({
      name: "REMOVE 감지",
      passed: removePatches.some((patchItem) => patchItem.op === "REMOVE" && patchItem.path.join(",") === "0,0"),
      detail: "기존 자식 노드가 사라지면 REMOVE patch가 생성되는지 확인",
    });

    const replacePatches = diff(root(el("div")), root(el("section")));
    tests.push({
      name: "REPLACE 감지",
      passed: replacePatches.some((patchItem) => patchItem.op === "REPLACE" && patchItem.path.join(",") === "0"),
      detail: "노드 타입이 달라질 때 REPLACE patch가 생성되는지 확인",
    });

    const nestedPatches = diff(
      root(el("section", {}, [el("p", {}, [el("strong", {}, [text("old")])])])),
      root(el("section", {}, [el("p", {}, [el("strong", {}, [text("new")])])]))
    );
    tests.push({
      name: "중첩 path 추적",
      passed: nestedPatches.some((patchItem) => patchItem.op === "TEXT" && patchItem.path.join(",") === "0,0,0,0"),
      detail: "깊은 중첩 구조에서도 정확한 path를 추적하는지 확인",
    });

    const childSummaryPatches = diff(root(el("div", {}, [el("span"), el("span")])), root(el("div", {}, [el("span")])));
    tests.push({
      name: "CHILDREN 요약 생성",
      passed: childSummaryPatches.some((patchItem) => patchItem.op === "CHILDREN"),
      detail: "자식 수 변화가 있을 때 구조 요약 patch를 남기는지 확인",
    });

    const testHistory = createHistoryManager(root(el("p", {}, [text("one")])));
    testHistory.push(root(el("p", {}, [text("two")])));
    testHistory.push(root(el("p", {}, [text("three")])));
    testHistory.undo();
    testHistory.push(root(el("p", {}, [text("branch")])));
    tests.push({
      name: "Undo 후 미래 history 제거",
      passed: testHistory.getSize() === 3 && !testHistory.canRedo(),
      detail: "undo 후 새 patch가 생기면 redo 스택이 잘리는지 확인",
    });

    const emptyRootPatches = diff(root(el("div", {}, [text("filled")])), root());
    tests.push({
      name: "빈 상태 처리",
      passed: emptyRootPatches.some((patchItem) => patchItem.op === "REMOVE"),
      detail: "빈 상태에서도 REMOVE patch가 안전하게 생성되는지 확인",
    });

    return tests;
  }

  function renderInternalTests() {
    const results = runInternalTests();
    testReport.innerHTML = "";

    results.forEach((result) => {
      const item = document.createElement("article");
      item.className = "test-item";
      item.innerHTML = `
        <div class="test-item__head">
          <strong>${result.name}</strong>
          <span class="test-badge ${result.passed ? "is-pass" : "is-fail"}">${result.passed ? "PASS" : "FAIL"}</span>
        </div>
        <p class="test-description">${result.detail}</p>
      `;
      testReport.appendChild(item);
    });
  }

  function handleDraftFormInput(event) {
    const target = event.target;

    if (!(target instanceof HTMLElement)) {
      return;
    }

    if (target.matches("input") || target.matches("textarea") || target.matches("select")) {
      updateDraftStateFromForm("Draft Editor 변경 사항을 Draft Preview에 반영했습니다.");
    }
  }

  function handleDraftFormClick(event) {
    const target = event.target;

    if (!(target instanceof HTMLElement)) {
      return;
    }

    const removeButton = target.closest('[data-action="remove-feature"]');
    if (removeButton) {
      const index = Number(removeButton.getAttribute("data-index"));
      if (Number.isInteger(index)) {
        handleRemoveFeature(index);
      }
    }
  }

  function attachEvents() {
    patchButton.addEventListener("click", handlePatch);
    undoButton.addEventListener("click", handleUndo);
    redoButton.addEventListener("click", handleRedo);
    resetButton.addEventListener("click", handleReset);
    addFeatureButton.addEventListener("click", handleAddFeature);
    draftForm.addEventListener("input", handleDraftFormInput);
    draftForm.addEventListener("change", handleDraftFormInput);
    draftForm.addEventListener("click", handleDraftFormClick);

    scenarioButtons.forEach((button) => {
      button.addEventListener("click", () => {
        runScenario(button.dataset.scenario);
      });
    });
  }

  function initialize() {
    initialVdom = domContainerToVdom(realDomRoot);
    historyManager = createHistoryManager(initialVdom);
    draftState = extractPageStateFromVdom(initialVdom);

    syncFormWithDraftState(draftState);
    renderDraftPreviewFromState(draftState);
    renderPatchLog([], "초기 상태: 실제 DOM을 Virtual DOM으로 변환하고 Draft Preview를 렌더링했습니다.");
    renderInternalTests();
    attachEvents();
    refreshUiState();
    setStatus("초기화 완료: committed DOM -> Virtual DOM 변환 후 Draft state와 Draft Preview를 동기화했습니다.");
  }

  initialize();
})();
