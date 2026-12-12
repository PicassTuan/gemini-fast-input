(function () {
  const HOST_ID = "gemini-native-fast-host";

  // Tùy chỉnh hiệu ứng Typewriter
  const TYPEWRITER_CONFIG = {
    enabled: false, // false: tắt hiệu ứng về gốc | true: bật lại
    placeholderBadge: " ⚡", // đổi thành "" nếu muốn bỏ dấu ⚡
    useSteps: true, // true: nấc từng chữ steps(N), false: mượt liên tục
    monospaceFont: false, // true: đổi font monospace kiểu máy đánh chữ
    cursorWidth: "2px",
    blinkSpeed: "0.4s",
  };

  let currentEditor = null;
  let enabled = true;
  let hostEl = null;
  let shadowRoot = null;
  let textareaEl = null;
  let mirrorEl = null;
  let placeholderEl = null;
  let phSizerEl = null;
  let phTextEl = null;
  let styleEl = null;
  let isSending = false;
  let hasDummy = false;
  let isFocused = false;
  let forwardingPaste = false;
  let currentHeight = 24;
  let resizeRaf = 0;
  let focusTimers = [];
  let previewObserver = null;
  let observedInputRoot = null;
  let taResizeObserver = null;

  let prevValue = "";
  let prevSelectionEnd = 0;

  const originalAttrs = new WeakMap();
  const savedStyles = new WeakMap();
  const focusBoundEditors = new WeakSet();

  function findGeminiEditor() {
    return (
      document.querySelector('rich-textarea div[contenteditable="true"]') ||
      document.querySelector('div[contenteditable="true"][role="textbox"]')
    );
  }

  function findInputRoot(editor) {
    if (!editor) return null;
    const known = editor.closest(
      "input-container, .input-area-container, .input-area, .text-input-field, fieldset, form"
    );
    if (known) return known;
    let node = editor.parentElement;
    for (
      let i = 0;
      i < 4 && node && node.parentElement && node.parentElement !== document.body;
      i++
    ) {
      node = node.parentElement;
    }
    return node || document.body;
  }

  function normalize(str) {
    return (str || "").replace(/\r\n/g, "\n").replace(/\u00A0/g, " ").trim();
  }

  function isVisibleClickableButton(btn) {
    if (!btn) return false;
    if (btn.disabled || btn.getAttribute("aria-disabled") === "true") return false;
    const label = (btn.getAttribute("aria-label") || "").toLowerCase();
    if (
      label.includes("stop") ||
      label.includes("dừng") ||
      label.includes("phản hồi") ||
      label.includes("feedback")
    ) {
      return false;
    }
    const rect = btn.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function findSendButton(editor) {
    const root = findInputRoot(editor || currentEditor);

    if (root) {
      const primary = root.querySelectorAll(
        'button.send-button, button[data-test-id="send-button"], .send-button-container button'
      );
      for (const btn of primary) {
        if (isVisibleClickableButton(btn)) return btn;
      }

      const secondary = root.querySelectorAll(
        'button[aria-label*="Send"], button[aria-label*="Gửi"], button[aria-label*="Submit"]'
      );
      for (const btn of secondary) {
        if (isVisibleClickableButton(btn)) return btn;
      }
    }

    const fallback = document.querySelectorAll(
      'button.send-button, button[data-test-id="send-button"]'
    );
    for (const btn of fallback) {
      if (isVisibleClickableButton(btn)) return btn;
    }
    return null;
  }

  function clearFocusTimers() {
    for (const id of focusTimers) clearTimeout(id);
    focusTimers = [];
  }

  function safeFocusTextarea(force) {
    if (!enabled || isSending || !textareaEl || !hostEl || !hostEl.isConnected) return;
    const active = document.activeElement;
    const root = findInputRoot(currentEditor);
    const canTakeFocus =
      force ||
      !active ||
      active === document.body ||
      active === currentEditor ||
      active === hostEl ||
      (root &&
        root.contains(active) &&
        active.tagName !== "BUTTON" &&
        active.getAttribute("role") !== "menuitem");

    if (canTakeFocus) {
      textareaEl.focus({ preventScroll: true });
    }
  }

  function scheduleFocusTextarea(force) {
    clearFocusTimers();
    safeFocusTextarea(force);
    requestAnimationFrame(() => safeFocusTextarea(force));
    for (const delay of [50, 150, 320]) {
      focusTimers.push(setTimeout(() => safeFocusTextarea(force), delay));
    }
  }

  function extractClipboardFiles(cd) {
    if (!cd) return [];
    const files = [];
    if (cd.files && cd.files.length > 0) {
      for (const f of cd.files) files.push(f);
    } else if (cd.items && cd.items.length > 0) {
      for (const item of cd.items) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
    }
    return files;
  }

  function saveOriginalAttrs(editor) {
    if (originalAttrs.has(editor)) return;
    originalAttrs.set(editor, {
      inlineCss: editor.style.cssText,
      tabindex: editor.getAttribute("tabindex"),
      ariaHidden: editor.getAttribute("aria-hidden"),
    });
  }

  function captureOriginalEditorStyle(editor) {
    if (savedStyles.has(editor)) return savedStyles.get(editor);
    saveOriginalAttrs(editor);

    const cs = window.getComputedStyle(editor);
    const beforeCs = window.getComputedStyle(editor, "::before");
    const fontSizeNum = parseFloat(cs.fontSize) || 16;
    const rawLineH = parseFloat(cs.lineHeight);
    const lineHeightNum = Number.isFinite(rawLineH)
      ? rawLineH
      : Math.round(fontSizeNum * 1.5);

    const padTop = parseFloat(cs.paddingTop) || 0;
    const padRight = parseFloat(cs.paddingRight) || 0;
    const padBottom = parseFloat(cs.paddingBottom) || 0;
    const padLeft = parseFloat(cs.paddingLeft) || 0;

    const singleLineH = Math.max(Math.ceil(lineHeightNum + padTop + padBottom), 24);

    const maxH =
      cs.maxHeight && cs.maxHeight !== "none" && cs.maxHeight !== "0px"
        ? cs.maxHeight
        : "220px";

    const info = {
      spellcheck: editor.getAttribute("spellcheck") || "false",
      fontFamily: cs.fontFamily || "inherit",
      fontSize: cs.fontSize || "16px",
      fontWeight: cs.fontWeight || "400",
      lineHeight: `${lineHeightNum}px`,
      lineHeightNum,
      letterSpacing: cs.letterSpacing || "normal",
      color: cs.color || "#e3e3e3",
      caretColor: cs.caretColor || cs.color || "#e3e3e3",
      paddingTop: `${padTop}px`,
      paddingRight: `${padRight}px`,
      paddingBottom: `${padBottom}px`,
      paddingLeft: `${padLeft}px`,
      margin: cs.margin || "0px",
      singleLineH,
      maxHeight: maxH,
      maxHeightNum: parseFloat(maxH) || 220,
      placeholderColor:
        beforeCs && beforeCs.color && beforeCs.color !== "rgba(0, 0, 0, 0)"
          ? beforeCs.color
          : "rgba(154, 160, 166, 0.85)",
      placeholder:
        editor.getAttribute("data-placeholder") ||
        editor.getAttribute("aria-placeholder") ||
        editor.getAttribute("aria-label") ||
        "Hỏi Gemini",
    };

    if (editor.getBoundingClientRect().width > 0) {
      savedStyles.set(editor, info);
    }
    return info;
  }

  function hideNativeEditor(editor) {
    saveOriginalAttrs(editor);
    const parent = editor.parentElement;
    if (parent && window.getComputedStyle(parent).position === "static") {
      parent.style.position = "relative";
    }
    editor.style.position = "absolute";
    editor.style.top = "0";
    editor.style.left = "0";
    editor.style.width = "100%";
    editor.style.height = "24px";
    editor.style.minHeight = "24px";
    editor.style.maxHeight = "24px";
    editor.style.opacity = "0";
    editor.style.pointerEvents = "none";
    editor.style.zIndex = "-1";
    editor.style.overflow = "hidden";
    editor.setAttribute("tabindex", "-1");
    editor.setAttribute("aria-hidden", "true");
  }

  function restoreNativeEditor(editor) {
    if (!editor) return;
    const attrs = originalAttrs.get(editor);
    if (!attrs) return;
    editor.style.cssText = attrs.inlineCss;
    if (attrs.tabindex === null) editor.removeAttribute("tabindex");
    else editor.setAttribute("tabindex", attrs.tabindex);
    if (attrs.ariaHidden === null) editor.removeAttribute("aria-hidden");
    else editor.setAttribute("aria-hidden", attrs.ariaHidden);
  }

  function replayPlaceholderAnimation() {
    if (!phTextEl) return;
    phTextEl.style.animation = "none";
    void phTextEl.offsetWidth;
    phTextEl.style.animation = "";
  }

  function syncMirrorMetrics() {
    if (!TYPEWRITER_CONFIG.enabled || !mirrorEl || !textareaEl) return;
    mirrorEl.style.height = textareaEl.style.height;
    if (textareaEl.clientWidth > 0) {
      mirrorEl.style.width = `${textareaEl.clientWidth}px`;
    }
    mirrorEl.scrollTop = textareaEl.scrollTop;
  }

  function renderMirror(animateFresh) {
    if (!TYPEWRITER_CONFIG.enabled) return;
    if (!mirrorEl || !textareaEl) return;
    const val = textareaEl.value;
    const selStart = textareaEl.selectionStart ?? val.length;
    const selEnd = textareaEl.selectionEnd ?? val.length;

    if (placeholderEl) {
      const wasHidden = placeholderEl.style.display === "none";
      const isEmpty = val.length === 0;
      placeholderEl.style.display = isEmpty ? "block" : "none";
      if (isEmpty && wasHidden) replayPlaceholderAnimation();
    }

    const frag = document.createDocumentFragment();

    if (val.length === 0) {
      if (isFocused) {
        const caret = document.createElement("span");
        caret.className = "tw-caret";
        frag.appendChild(caret);
        frag.appendChild(document.createTextNode("\u200B"));
        mirrorEl.replaceChildren(frag);
      } else {
        mirrorEl.textContent = "";
      }
      prevValue = val;
      prevSelectionEnd = selEnd;
      syncMirrorMetrics();
      return;
    }

    const addedLen = val.length - prevValue.length;
    const shouldAnimate =
      animateFresh &&
      selStart === selEnd &&
      addedLen > 0 &&
      addedLen <= 3 &&
      selEnd === prevSelectionEnd + addedLen;

    const freshText = shouldAnimate ? val.slice(selEnd - addedLen, selEnd) : "";

    if (shouldAnimate && freshText && !freshText.includes("\n")) {
      const before = val.slice(0, selEnd - addedLen);
      if (before) frag.appendChild(document.createTextNode(before));

      const span = document.createElement("span");
      span.className = "tw-char-in";
      span.textContent = freshText;
      frag.appendChild(span);
    } else {
      const before = val.slice(0, selEnd);
      if (before) frag.appendChild(document.createTextNode(before));
    }

    if (isFocused && selStart === selEnd) {
      const caret = document.createElement("span");
      caret.className = "tw-caret";
      frag.appendChild(caret);
    }

    const after = val.slice(selEnd);
    frag.appendChild(document.createTextNode(after + "\u200B"));

    mirrorEl.replaceChildren(frag);
    prevValue = val;
    prevSelectionEnd = selEnd;
    syncMirrorMetrics();
  }

  function applyThemeAndStyle(editor, info) {
    if (!textareaEl || !styleEl || !editor || !info) return;
    const twOn = TYPEWRITER_CONFIG.enabled;
    const liveCs = window.getComputedStyle(editor);
    const textColor = liveCs.color || info.color;
    const caretColor = liveCs.caretColor || info.caretColor || textColor;

    const basePlaceholder =
      editor.getAttribute("data-placeholder") ||
      editor.getAttribute("aria-placeholder") ||
      info.placeholder;
    const fullPlaceholder = `${basePlaceholder}${TYPEWRITER_CONFIG.placeholderBadge}`;
    const charCount = Math.max(Array.from(fullPlaceholder).length, 1);

    if (phSizerEl) phSizerEl.textContent = fullPlaceholder;
    if (phTextEl) phTextEl.textContent = fullPlaceholder;

    if (!twOn) {
      if (placeholderEl) placeholderEl.style.display = "none";
      if (mirrorEl) {
        mirrorEl.style.display = "none";
        mirrorEl.textContent = "";
      }
    } else if (mirrorEl) {
      mirrorEl.style.display = "block";
    }

    const fontStack =
      twOn && TYPEWRITER_CONFIG.monospaceFont
        ? 'ui-monospace, "Cascadia Code", "Fira Code", Consolas, monospace'
        : info.fontFamily;
    const typingTiming = TYPEWRITER_CONFIG.useSteps
      ? `steps(${charCount})`
      : "ease-out";
    const typingDuration = `${Math.min(Math.max(charCount * 0.085, 0.7), 2.2).toFixed(2)}s`;

    hostEl.style.margin = info.margin;
    textareaEl.setAttribute("spellcheck", info.spellcheck);
    textareaEl.placeholder = twOn ? "" : fullPlaceholder;

    styleEl.textContent = `
      :host {
        display: block;
        width: 100%;
        flex: 1 1 auto;
        min-width: 0;
        text-align: left;
      }
      .tw-wrap {
        position: relative;
        width: 100%;
        text-align: left;
      }
      .tw-placeholder {
        display: ${twOn ? "block" : "none"};
        position: absolute;
        top: ${info.paddingTop};
        left: calc(${info.paddingLeft} + 3px);
        right: ${info.paddingRight};
        pointer-events: none;
        z-index: 1;
        overflow: hidden;
        text-align: left;
        font-family: ${fontStack};
        font-size: ${info.fontSize};
        font-weight: ${info.fontWeight};
        line-height: ${info.lineHeight};
        letter-spacing: ${info.letterSpacing};
        color: ${info.placeholderColor};
      }
      .tw-ph-box {
        position: relative;
        display: inline-block;
        max-width: 100%;
        vertical-align: top;
      }
      .tw-ph-sizer {
        visibility: hidden;
        white-space: nowrap;
        padding-right: 3px;
      }
      .tw-ph-text {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        overflow: hidden;
        white-space: nowrap;
        box-sizing: border-box;
        border-right: none;
        animation: tw-typing ${typingDuration} ${typingTiming} forwards;
      }
      .tw-mirror,
      textarea {
        display: block;
        width: 100%;
        min-height: ${info.singleLineH}px;
        max-height: ${info.maxHeight};
        padding: ${info.paddingTop} ${info.paddingRight} ${info.paddingBottom} ${info.paddingLeft};
        margin: 0;
        border: none;
        outline: none;
        box-shadow: none;
        box-sizing: border-box;
        text-align: left;
        font-family: ${fontStack};
        font-size: ${info.fontSize};
        font-weight: ${info.fontWeight};
        line-height: ${info.lineHeight};
        letter-spacing: ${info.letterSpacing};
        white-space: pre-wrap;
        word-wrap: break-word;
        overflow-wrap: break-word;
      }
      .tw-mirror {
        display: ${twOn ? "block" : "none"};
        position: absolute;
        top: 0;
        left: 0;
        pointer-events: none;
        overflow: hidden;
        z-index: 1;
        color: ${textColor};
        background: transparent;
      }
      textarea {
        position: relative;
        z-index: 2;
        resize: none;
        overflow-y: hidden;
        background: transparent;
        color: ${twOn ? "transparent" : textColor};
        -webkit-text-fill-color: ${twOn ? "transparent" : textColor};
        caret-color: ${twOn ? "transparent" : caretColor};
        scrollbar-width: thin;
        scrollbar-color: rgba(142, 145, 143, 0.45) transparent;
      }
      textarea::placeholder {
        color: ${info.placeholderColor};
        opacity: 1;
      }
      textarea::selection {
        background: rgba(168, 199, 250, 0.32);
        color: ${twOn ? "transparent" : "inherit"};
        -webkit-text-fill-color: ${twOn ? "transparent" : "inherit"};
      }
      textarea::-webkit-scrollbar {
        width: 6px;
      }
      textarea::-webkit-scrollbar-track {
        background: transparent;
      }
      textarea::-webkit-scrollbar-thumb {
        background: rgba(142, 145, 143, 0.45);
        border-radius: 999px;
      }
      textarea::-webkit-scrollbar-thumb:hover {
        background: rgba(142, 145, 143, 0.7);
      }
      .tw-char-in {
        display: inline-block;
        vertical-align: baseline;
        white-space: pre;
        animation: tw-char-reveal 95ms ${TYPEWRITER_CONFIG.useSteps ? "steps(2)" : "ease-out"} forwards;
      }
      .tw-caret {
        display: inline-block;
        position: relative;
        width: 0;
        height: 1.12em;
        vertical-align: text-bottom;
      }
      .tw-caret::after {
        content: "";
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        border-right: ${TYPEWRITER_CONFIG.cursorWidth} solid ${caretColor};
        animation: tw-cursor ${TYPEWRITER_CONFIG.blinkSpeed} step-end infinite alternate;
      }
      @keyframes tw-typing {
        from { width: 0; }
        to { width: 100%; }
      }
      @keyframes tw-cursor {
        50% { border-color: transparent; }
      }
      @keyframes tw-char-reveal {
        from {
          clip-path: inset(0 100% 0 0);
          opacity: 0.25;
        }
        to {
          clip-path: inset(0 0 0 0);
          opacity: 1;
        }
      }
    `;

    currentHeight = info.singleLineH;
    textareaEl.style.height = `${info.singleLineH}px`;
    if (twOn) renderMirror(false);
  }

  function autoResizeTextarea() {
    if (!textareaEl || !currentEditor) return;
    const info = savedStyles.get(currentEditor);
    const minH = (info && info.singleLineH) || 24;
    const maxH = (info && info.maxHeightNum) || 220;

    if (currentHeight > minH) {
      textareaEl.style.height = `${minH}px`;
    }

    const scrollH = textareaEl.scrollHeight;
    const nextH = Math.min(Math.max(scrollH, minH), maxH);

    if (nextH !== currentHeight || textareaEl.style.height !== `${nextH}px`) {
      currentHeight = nextH;
      textareaEl.style.height = `${nextH}px`;
    }

    const nextOverflow = scrollH > maxH ? "auto" : "hidden";
    if (textareaEl.style.overflowY !== nextOverflow) {
      textareaEl.style.overflowY = nextOverflow;
    }

    syncMirrorMetrics();
  }

  function scheduleResize() {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      autoResizeTextarea();
    });
  }

  function setEditorLinesFallback(editor, text) {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    editor.innerHTML = "";
    for (const line of lines) {
      const p = document.createElement("p");
      if (line.length === 0) {
        p.appendChild(document.createElement("br"));
      } else {
        p.textContent = line;
      }
      editor.appendChild(p);
    }
    editor.classList.remove("ql-blank");
    editor.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        cancelable: true,
        inputType: "insertText",
        data: text,
      })
    );
    editor.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function clearNativeEditor(editor) {
    editor.innerHTML = "<p><br></p>";
    editor.classList.add("ql-blank");
    editor.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "deleteContentBackward",
      })
    );
  }

  function injectTextIntoEditor(editor, text) {
    editor.removeAttribute("aria-hidden");
    editor.removeAttribute("tabindex");
    editor.focus({ preventScroll: true });

    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    sel.removeAllRanges();
    sel.addRange(range);

    let ok = false;
    try {
      ok = document.execCommand("insertText", false, text);
    } catch (_) {
      ok = false;
    }

    if (!ok || normalize(editor.innerText || editor.textContent) !== normalize(text)) {
      setEditorLinesFallback(editor, text);
    }
  }

  function primeSendButtonForMouse() {
    if (!currentEditor || !textareaEl || isSending || hasDummy) return;
    if (!textareaEl.value.trim()) return;
    hasDummy = true;
    currentEditor.innerHTML = "<p>.</p>";
    currentEditor.classList.remove("ql-blank");
    currentEditor.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: ".",
      })
    );
  }

  async function sendPrompt() {
    if (isSending || !textareaEl || !currentEditor) return;
    const text = textareaEl.value;
    const trimmed = text.trim();

    if (!trimmed) {
      const btn = findSendButton(currentEditor);
      if (btn) {
        isSending = true;
        btn.click();
        setTimeout(() => {
          isSending = false;
          scheduleFocusTextarea(false);
        }, 180);
      }
      return;
    }

    isSending = true;
    clearFocusTimers();
    try {
      injectTextIntoEditor(currentEditor, text);

      const expected = normalize(text);
      const syncDeadline = Date.now() + 700;
      let synced = false;

      while (Date.now() < syncDeadline) {
        const current = normalize(currentEditor.innerText || currentEditor.textContent);
        if (current === expected) {
          synced = true;
          break;
        }
        setEditorLinesFallback(currentEditor, text);
        await new Promise((r) => setTimeout(r, 40));
      }

      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r))
      );
      await new Promise((r) => setTimeout(r, 120));

      let sendBtn = null;
      const btnDeadline = Date.now() + 2500;
      while (Date.now() < btnDeadline) {
        sendBtn = findSendButton(currentEditor);
        if (sendBtn) break;
        await new Promise((r) => setTimeout(r, 40));
      }

      if (sendBtn) {
        sendBtn.click();
      } else {
        currentEditor.focus({ preventScroll: true });
        currentEditor.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true,
          })
        );
      }

      await new Promise((r) => setTimeout(r, 140));
      const remaining = normalize(currentEditor.innerText || currentEditor.textContent);
      if (remaining === expected) {
        currentEditor.focus({ preventScroll: true });
        currentEditor.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true,
          })
        );
        await new Promise((r) => setTimeout(r, 100));
      }

      const afterSend = normalize(currentEditor.innerText || currentEditor.textContent);
      if (!afterSend || afterSend !== expected || (synced && sendBtn)) {
        textareaEl.value = "";
        hasDummy = false;
        autoResizeTextarea();
        renderMirror(false);
      }
    } finally {
      if (enabled && currentEditor) {
        currentEditor.setAttribute("tabindex", "-1");
        currentEditor.setAttribute("aria-hidden", "true");
      }
      setTimeout(() => {
        isSending = false;
        scheduleFocusTextarea(true);
      }, 150);
    }
  }

  function createHost() {
    const host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText = "display: block; width: 100%; flex: 1 1 auto; min-width: 0;";

    shadowRoot = host.attachShadow({ mode: "open" });
    styleEl = document.createElement("style");

    const wrap = document.createElement("div");
    wrap.className = "tw-wrap";

    placeholderEl = document.createElement("div");
    placeholderEl.className = "tw-placeholder";
    placeholderEl.setAttribute("aria-hidden", "true");

    const phBox = document.createElement("span");
    phBox.className = "tw-ph-box";
    phSizerEl = document.createElement("span");
    phSizerEl.className = "tw-ph-sizer";
    phTextEl = document.createElement("span");
    phTextEl.className = "tw-ph-text";
    phBox.appendChild(phSizerEl);
    phBox.appendChild(phTextEl);
    placeholderEl.appendChild(phBox);

    mirrorEl = document.createElement("div");
    mirrorEl.className = "tw-mirror";
    mirrorEl.setAttribute("aria-hidden", "true");

    const ta = document.createElement("textarea");
    ta.id = "native-fast-input";
    ta.rows = 1;
    ta.setAttribute("autocomplete", "off");
    ta.setAttribute("spellcheck", "false");

    wrap.appendChild(placeholderEl);
    wrap.appendChild(mirrorEl);
    wrap.appendChild(ta);

    shadowRoot.appendChild(styleEl);
    shadowRoot.appendChild(wrap);

    ta.addEventListener("input", (e) => {
      if (hasDummy && !ta.value.trim() && currentEditor) {
        hasDummy = false;
        clearNativeEditor(currentEditor);
      }
      renderMirror(!e.isComposing);
      scheduleResize();
    });

    ta.addEventListener("scroll", () => {
      if (TYPEWRITER_CONFIG.enabled && mirrorEl) {
        mirrorEl.scrollTop = ta.scrollTop;
      }
    });

    ta.addEventListener("focus", () => {
      isFocused = true;
      renderMirror(false);
    });

    ta.addEventListener("blur", () => {
      isFocused = false;
      renderMirror(false);
    });

    ["keyup", "mouseup", "click", "select"].forEach((evt) => {
      ta.addEventListener(evt, () => renderMirror(false));
    });

    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendPrompt();
        return;
      }
      if (
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "Home" ||
        e.key === "End"
      ) {
        requestAnimationFrame(() => renderMirror(false));
      }
    });

    [
      "keydown",
      "keyup",
      "keypress",
      "compositionstart",
      "compositionupdate",
      "compositionend",
    ].forEach((evt) => {
      ta.addEventListener(evt, (e) => e.stopPropagation());
    });

    taResizeObserver = new ResizeObserver(() => syncMirrorMetrics());
    taResizeObserver.observe(ta);

    textareaEl = ta;
    return host;
  }

  function bindInputRootObserver(editor) {
    const root = findInputRoot(editor);
    if (!root || root === observedInputRoot) return;
    if (previewObserver) previewObserver.disconnect();
    observedInputRoot = root;

    previewObserver = new MutationObserver((mutations) => {
      if (!enabled || isSending) return;
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (
            node.matches?.(
              'uploader-file-preview, [class*="file-preview"], [class*="attachment"], img'
            ) ||
            node.querySelector?.(
              'uploader-file-preview, [class*="file-preview"], img'
            )
          ) {
            scheduleFocusTextarea(false);
            return;
          }
        }
      }
    });

    previewObserver.observe(root, { childList: true, subtree: true });
  }

  function mountToEditor(editor) {
    if (!editor || !editor.parentElement) return;
    const parent = editor.parentElement;

    if (!hostEl) {
      hostEl = createHost();
    }

    currentEditor = editor;

    if (!focusBoundEditors.has(editor)) {
      focusBoundEditors.add(editor);
      editor.addEventListener("focus", () => {
        if (!enabled || isSending || !textareaEl) return;
        requestAnimationFrame(() => safeFocusTextarea(true));
      });
    }

    if (enabled) {
      const info = captureOriginalEditorStyle(editor);
      if (hostEl.parentElement !== parent) {
        parent.insertBefore(hostEl, editor);
      }
      hostEl.style.display = "block";
      hideNativeEditor(editor);
      applyThemeAndStyle(editor, info);
      autoResizeTextarea();
      bindInputRootObserver(editor);

      const rich = editor.closest("rich-textarea") || parent;
      if (rich && rich.dataset.geminiFastBound !== "1") {
        rich.dataset.geminiFastBound = "1";
        rich.addEventListener("mousedown", (e) => {
          if (!enabled || !textareaEl) return;
          if (e.target === hostEl || hostEl.contains(e.target)) return;
          setTimeout(() => safeFocusTextarea(true), 0);
        });
      }
    } else {
      hostEl.style.display = "none";
      restoreNativeEditor(editor);
      if (textareaEl && textareaEl.value.trim()) {
        injectTextIntoEditor(editor, textareaEl.value);
      } else if (hasDummy) {
        clearNativeEditor(editor);
      }
      hasDummy = false;
    }
  }

  function insertTextAtCursor(ta, text) {
    if (!text) return;
    ta.focus({ preventScroll: true });
    let inputFired = false;
    const onInput = () => {
      inputFired = true;
    };
    ta.addEventListener("input", onInput, { once: true });
    let ok = false;
    try {
      ok = document.execCommand("insertText", false, text);
    } catch (_) {
      ok = false;
    }
    ta.removeEventListener("input", onInput);
    if (!ok || !inputFired) {
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? ta.value.length;
      ta.setRangeText(text, start, end, "end");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
    renderMirror(false);
    scheduleResize();
  }

  window.addEventListener(
    "paste",
    (e) => {
      if (!enabled || isSending || forwardingPaste) return;
      const cd = e.clipboardData;
      if (!cd) return;

      const path = e.composedPath ? e.composedPath() : [];
      const inFastInput =
        (textareaEl && path.includes(textareaEl)) ||
        (hostEl && path.includes(hostEl));
      const inNativeEditor = currentEditor && path.includes(currentEditor);

      const files = extractClipboardFiles(cd);

      if (files.length > 0) {
        if (inFastInput && currentEditor) {
          e.preventDefault();
          e.stopImmediatePropagation();
          const dt = new DataTransfer();
          files.forEach((f) => dt.items.add(f));
          forwardingPaste = true;
          try {
            currentEditor.dispatchEvent(
              new ClipboardEvent("paste", {
                clipboardData: dt,
                bubbles: true,
                cancelable: true,
              })
            );
          } finally {
            forwardingPaste = false;
          }
          scheduleFocusTextarea(true);
        } else {
          scheduleFocusTextarea(false);
        }
        return;
      }

      if (inFastInput || inNativeEditor) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const text = cd.getData("text/plain");
        if (textareaEl) insertTextAtCursor(textareaEl, text);
      }
    },
    true
  );

  document.addEventListener(
    "mouseover",
    (e) => {
      if (!enabled || isSending || hasDummy || !textareaEl || !textareaEl.value.trim()) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (
        target.closest(
          '.send-button-container, .mic-button-container, button.send-button, button[aria-label*="Mic"], button[aria-label*="Micrô"], button[aria-label*="Send"], button[aria-label*="Gửi"]'
        )
      ) {
        primeSendButtonForMouse();
      }
    },
    true
  );

  document.addEventListener(
    "click",
    (e) => {
      if (!enabled || isSending || !textareaEl) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      const root = findInputRoot(currentEditor);
      if (root && !root.contains(target)) return;
      const btn = target.closest(
        'button.send-button, button[data-test-id="send-button"], .send-button-container button, button[aria-label*="Send"], button[aria-label*="Gửi"]'
      );
      if (!btn || !isVisibleClickableButton(btn)) return;
      if (!textareaEl.value.trim()) return;

      e.preventDefault();
      e.stopImmediatePropagation();
      sendPrompt();
    },
    true
  );

  window.addEventListener("keydown", (e) => {
    if (e.altKey && e.key.toLowerCase() === "g") {
      e.preventDefault();
      enabled = !enabled;
      if (currentEditor) {
        mountToEditor(currentEditor);
        if (enabled && textareaEl) setTimeout(() => safeFocusTextarea(true), 30);
        else if (!enabled) setTimeout(() => currentEditor.focus(), 30);
      }
    }
  });

  function tick() {
    const editor = findGeminiEditor();
    if (!editor) return;
    if (
      editor !== currentEditor ||
      (enabled &&
        (!hostEl || !hostEl.isConnected || hostEl.parentElement !== editor.parentElement))
    ) {
      hasDummy = false;
      mountToEditor(editor);
    }
  }

  const observer = new MutationObserver(tick);
  observer.observe(document.body, { childList: true, subtree: true });

  const timer = setInterval(tick, 800);
  window.addEventListener("beforeunload", () => clearInterval(timer));

  tick();
})();