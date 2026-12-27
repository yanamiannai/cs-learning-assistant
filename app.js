(function () {
  "use strict";

  var core = window.CSAssistantCore;
  var KB = window.CS_KNOWLEDGE_BASE || [];
  var MODES = core.MODES;
  var MODEL_ENDPOINT = "https://text.pollinations.ai/openai";
  var MODEL_NAME = "openai-fast";
  var SVG_NS = "http://www.w3.org/2000/svg";

  var state = {
    view: "chat",
    mode: "teach",
    busy: false,
    messages: [],
    activeRequest: null,
    kbCourse: "all",
    kbQuery: "",
    lab: {
      tree: null,
      layout: null,
      active: 0,
      playing: false,
      timer: null
    }
  };

  var $ = function (selector) {
    return document.querySelector(selector);
  };
  var $$ = function (selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  };

  var els = {
    sidebar: $("#sidebar"),
    sidebarBackdrop: $("#sidebarBackdrop"),
    mobileMenuBtn: $("#mobileMenuBtn"),
    pageTitle: $("#pageTitle"),
    openPromptBtn: $("#openPromptBtn"),
    newChatBtn: $("#newChatBtn"),
    chatScroll: $("#chatScroll"),
    welcome: $("#welcome"),
    messageList: $("#messageList"),
    modeList: $("#modeList"),
    modeRibbonLabel: $("#modeRibbonLabel"),
    modeRibbonHint: $("#modeRibbonHint"),
    composer: $("#composer"),
    messageInput: $("#messageInput"),
    sendBtn: $("#sendBtn"),
    navKbCount: $("#navKbCount"),
    kbSearch: $("#kbSearch"),
    kbFilters: $("#kbFilters"),
    kbGrid: $("#kbGrid"),
    promptModal: $("#promptModal"),
    closePromptBtn: $("#closePromptBtn"),
    copyPromptBtn: $("#copyPromptBtn"),
    promptPre: $("#promptPre"),
    modePromptGrid: $("#modePromptGrid"),
    toast: $("#toast"),
    bstForm: $("#bstForm"),
    seqInput: $("#seqInput"),
    seqError: $("#seqError"),
    buildBtn: $("#buildBtn"),
    playBtn: $("#playBtn"),
    playBtnText: $("#playBtnText"),
    resetBtn: $("#resetBtn"),
    bstSvg: $("#bstSvg"),
    tokenList: $("#tokenList"),
    resultCount: $("#resultCount"),
    resultNote: $("#resultNote"),
    metricNodes: $("#metricNodes"),
    metricHeight: $("#metricHeight"),
    metricOrder: $("#metricOrder")
  };

  var pageTitles = {
    chat: "学习对话",
    kb: "课程知识库",
    lab: "算法演算室"
  };

  var courseClasses = {
    "数据结构": "",
    "算法基础": "algorithm",
    "操作系统": "os",
    "计算机网络": "network"
  };

  function icon(name, className) {
    return '<svg class="icon ' + (className || "") + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function makeId(prefix) {
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }

  var toastTimer = null;
  function showToast(message) {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      els.toast.hidden = true;
    }, 2300);
  }

  async function copyText(text, successMessage) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        var area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        area.remove();
      }
      showToast(successMessage || "已复制到剪贴板");
      return true;
    } catch (error) {
      showToast("复制失败，请手动选择文本复制");
      return false;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Views & modes                                                     */
  /* ---------------------------------------------------------------- */

  function closeSidebar() {
    els.sidebar.classList.remove("open");
    els.sidebarBackdrop.classList.remove("show");
  }

  function setView(view) {
    if (!pageTitles[view]) return;
    state.view = view;
    $$(".view").forEach(function (section) {
      section.classList.toggle("active", section.id === "view-" + view);
    });
    $$(".nav-item").forEach(function (button) {
      button.classList.toggle("active", button.getAttribute("data-view") === view);
    });
    els.pageTitle.textContent = pageTitles[view];
    closeSidebar();
    if (view === "lab" && !state.lab.tree) buildLabFromInput(true);
  }

  function setMode(mode, options) {
    if (!MODES[mode]) return;
    var opts = options || {};
    state.mode = mode;
    $$(".mode-item").forEach(function (button) {
      button.classList.toggle("active", button.getAttribute("data-mode") === mode);
    });
    els.modeRibbonLabel.textContent = MODES[mode].label;
    els.modeRibbonHint.textContent = "· " + MODES[mode].short;
    if (!opts.silent) {
      showToast("已切换到「" + MODES[mode].label + "」模式");
      if (state.view !== "chat") setView("chat");
      if (window.matchMedia("(min-width: 961px)").matches) els.messageInput.focus();
    }
  }

  /* ---------------------------------------------------------------- */
  /* Markdown rendering                                                */
  /* ---------------------------------------------------------------- */

  function renderMarkdown(text) {
    var raw = String(text || "");
    var html;
    try {
      html = window.marked ? window.marked.parse(raw, { gfm: true, breaks: true }) : escapeHtml(raw).replace(/\n/g, "<br>");
    } catch (error) {
      html = escapeHtml(raw).replace(/\n/g, "<br>");
    }
    if (window.DOMPurify) {
      html = window.DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
    }
    return html.replace(/\[资料\s*(\d+)\]/g, '<span class="citation">资料$1</span>');
  }

  /* ---------------------------------------------------------------- */
  /* Chat                                                              */
  /* ---------------------------------------------------------------- */

  function scrollChatToBottom(behavior) {
    window.requestAnimationFrame(function () {
      els.chatScroll.scrollTo({ top: els.chatScroll.scrollHeight, behavior: behavior || "smooth" });
    });
  }

  function scrollToLatestExchange() {
    window.requestAnimationFrame(function () {
      var nodes = $$(".msg", els.messageList);
      if (nodes.length < 2) {
        scrollChatToBottom("smooth");
        return;
      }
      var userNode = nodes[nodes.length - 2];
      var position = els.chatScroll.scrollTop + userNode.getBoundingClientRect().top - els.chatScroll.getBoundingClientRect().top - 16;
      els.chatScroll.scrollTo({ top: Math.max(0, position), behavior: "smooth" });
    });
  }

  function updateComposerState() {
    els.sendBtn.disabled = state.busy;
    els.messageInput.setAttribute("aria-busy", state.busy ? "true" : "false");
  }

  function autoResizeInput() {
    els.messageInput.style.height = "auto";
    els.messageInput.style.height = Math.min(130, Math.max(25, els.messageInput.scrollHeight)) + "px";
  }

  function updateWelcomeVisibility() {
    els.welcome.hidden = state.messages.length > 0;
  }

  function renderRetrievalStrip(message) {
    var hits = message.hits || [];
    if (!hits.length) {
      return '<div class="retrieval-strip miss">' + icon("info") + "知识库未命中 · 将基于通用知识谨慎作答，并提示核对教材</div>";
    }
    var names = hits.map(function (hit) { return escapeHtml(hit.entry.title); }).join("、");
    return '<div class="retrieval-strip">' + icon("search") + "已检索课程知识库 · 命中 <strong>" + names + "</strong></div>";
  }

  function renderAssistantContent(message) {
    if (message.status === "pending") {
      return '<div class="typing"><span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>正在检索资料并组织讲解…</span></div>';
    }
    if (message.status === "error") {
      var error = message.error || {};
      var title = error.type === "rate_limit" ? "免费推理通道正在冷却" : "这次没有连上模型服务";
      var body = error.type === "rate_limit"
        ? "为保障免费通道可用，当前网络每 45 秒可以完成一次生成。你的问题已经保留，等待片刻后点击下方按钮即可继续。"
        : "可能是网络波动或模型服务繁忙。你的问题已经保留，可以稍后重试，或换一种问法。";
      var buttonText = error.type === "rate_limit" ? "冷却中，请稍候" : "重新生成";
      var disabled = error.type === "rate_limit" && error.retryAt > Date.now();
      return '<div class="notice">' +
        '<span class="notice-icon">' + icon("clock") + "</span>" +
        "<div><strong>" + title + "</strong><p>" + body + "</p>" +
        '<button class="retry-btn" type="button" data-retry="' + escapeHtml(message.id) + '"' + (disabled ? " disabled" : "") + ">" + buttonText + "</button></div></div>";
    }
    return '<div class="markdown">' + renderMarkdown(message.content) + "</div>";
  }

  function renderSources(message) {
    var hits = message.hits || [];
    if (!hits.length || message.status !== "done") return "";
    return '<div class="source-row"><span class="source-label">参考知识库</span>' +
      hits.map(function (hit) {
        return '<button class="source-chip" type="button" data-kb="' + escapeHtml(hit.entry.id) + '">' + icon("book") + escapeHtml(hit.entry.title) + "</button>";
      }).join("") + "</div>";
  }

  function messageToHtml(message, isNew) {
    if (message.role === "user") {
      return '<div class="msg user' + (isNew ? " enter" : "") + '" data-msg-id="' + escapeHtml(message.id) + '">' +
        '<div class="user-bubble">' + escapeHtml(message.content) + "</div></div>";
    }
    var mode = MODES[message.mode] || MODES.teach;
    var copyButton = message.status === "done"
      ? '<button class="copy-btn" type="button" data-copy="' + escapeHtml(message.id) + '" title="复制回答">' + icon("copy") + "<span>复制</span></button>"
      : "";
    return '<div class="msg assistant' + (isNew ? " enter" : "") + '" data-msg-id="' + escapeHtml(message.id) + '">' +
      '<div class="assistant-avatar" aria-hidden="true">' + icon("sparkles") + "</div>" +
      '<div class="assistant-body">' +
      '<div class="assistant-meta"><span class="assistant-name">小计</span><span class="assistant-role">计算机课程助教</span><span class="mode-tag">' + escapeHtml(mode.label) + "</span>" + copyButton + "</div>" +
      renderRetrievalStrip(message) +
      '<div class="assistant-card' + (message.status === "error" ? " error-card" : "") + '" data-assistant-card="' + escapeHtml(message.id) + '">' + renderAssistantContent(message) + "</div>" +
      renderSources(message) +
      "</div></div>";
  }

  function renderMessages() {
    updateWelcomeVisibility();
    els.messageList.innerHTML = state.messages.map(function (message, index) {
      var isNew = !message._seen;
      if (isNew) message._seen = true;
      return messageToHtml(message, isNew && index === state.messages.length - 1);
    }).join("");
    state.messages.forEach(function (message) {
      if (message._timer) window.clearInterval(message._timer);
      if (message.status === "error" && message.error && message.error.retryAt) {
        startRetryCountdown(message);
      }
    });
  }

  function startRetryCountdown(message) {
    var tick = function () {
      var button = els.messageList.querySelector('[data-retry="' + message.id + '"]');
      if (!button) {
        if (message._timer) window.clearInterval(message._timer);
        message._timer = null;
        return;
      }
      var remaining = Math.max(0, Math.ceil((message.error.retryAt - Date.now()) / 1000));
      if (remaining > 0) {
        button.disabled = true;
        button.textContent = "冷却中 · " + remaining + " 秒后可重试";
      } else {
        button.disabled = false;
        button.textContent = "重新生成";
        if (message._timer) window.clearInterval(message._timer);
        message._timer = null;
      }
    };
    tick();
    if (message.error.retryAt > Date.now()) {
      message._timer = window.setInterval(tick, 500);
    }
  }

  async function requestModel(prompt, signal) {
    var response;
    try {
      response = await fetch(MODEL_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: MODEL_NAME,
          messages: [{ role: "user", content: prompt }],
          temperature: 0.35,
          max_tokens: 1050,
          private: true
        }),
        signal: signal
      });
    } catch (error) {
      if (error && error.name === "AbortError") throw error;
      var networkError = new Error("网络请求失败");
      networkError.isRateLimit = false;
      throw networkError;
    }

    var raw = await response.text();
    var data = null;
    try {
      data = JSON.parse(raw);
    } catch (error) {
      data = null;
    }

    if (!response.ok) {
      var serverMessage = data && data.error && data.error.message ? data.error.message : "模型服务返回 " + response.status;
      var rateLimited = response.status === 402 || response.status === 429 || (data && data.error && data.error.code === "FREE_LIMIT");
      var retryAfter = 45;
      var match = serverMessage.match(/Retry after\s+(\d+)\s*s/i);
      if (match) {
        retryAfter = Number(match[1]);
      } else {
        var stamp = data && data.error && data.error.timestamp;
        if (stamp) {
          var parsedStamp = new Date(stamp).getTime();
          if (Number.isFinite(parsedStamp)) {
            retryAfter = Math.ceil((parsedStamp + 45000 - Date.now()) / 1000);
          }
        }
      }
      var apiError = new Error(serverMessage);
      apiError.isRateLimit = rateLimited;
      apiError.retryAfter = Math.max(1, Math.min(120, retryAfter || 45));
      throw apiError;
    }

    var content = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : "";
    if (Array.isArray(content)) {
      content = content.map(function (part) { return part.text || ""; }).join("");
    }
    content = String(content || "").trim();
    if (!content) {
      var emptyError = new Error("模型返回了空内容");
      emptyError.isRateLimit = false;
      throw emptyError;
    }
    return content;
  }

  async function generateAnswer(messageId) {
    var message = state.messages.find(function (item) { return item.id === messageId; });
    if (!message || message.role !== "assistant") return;
    if (message._timer) {
      window.clearInterval(message._timer);
      message._timer = null;
    }
    if (state.activeRequest) {
      try { state.activeRequest.abort(); } catch (error) { /* ignore */ }
    }
    var controller = new AbortController();
    state.activeRequest = controller;
    state.busy = true;
    message.status = "pending";
    message.error = null;
    message.content = "";
    updateComposerState();
    renderMessages();
    scrollChatToBottom("smooth");

    var timeout = window.setTimeout(function () { controller.abort(); }, 95000);
    try {
      var prompt = core.buildCombinedPrompt({
        mode: message.mode,
        question: message.question,
        hits: message.hits,
        history: message.history
      });
      var answer = await requestModel(prompt, controller.signal);
      window.clearTimeout(timeout);
      if (!state.messages.includes(message)) return;
      message.content = answer;
      message.status = "done";
      message.completedAt = Date.now();
    } catch (error) {
      window.clearTimeout(timeout);
      if (!state.messages.includes(message)) return;
      if (error && error.name === "AbortError" && !state.messages.includes(message)) return;
      message.status = "error";
      if (error && error.isRateLimit) {
        message.error = {
          type: "rate_limit",
          retryAt: Date.now() + (error.retryAfter || 45) * 1000 + 650,
          detail: error.message
        };
      } else {
        message.error = {
          type: "network",
          detail: error && error.message ? error.message : "未知错误"
        };
      }
    } finally {
      if (state.activeRequest === controller) state.activeRequest = null;
      state.busy = false;
      updateComposerState();
      if (state.messages.includes(message)) {
        renderMessages();
        if (message.status === "done") scrollToLatestExchange();
        else scrollChatToBottom("smooth");
      }
    }
  }

  function submitQuestion(text, options) {
    var question = String(text == null ? "" : text).trim();
    if (!question) {
      els.messageInput.focus();
      return;
    }
    if (state.busy) {
      showToast("小计正在回答，请等这次回答结束");
      return;
    }
    var opts = options || {};
    if (opts.mode && MODES[opts.mode]) setMode(opts.mode, { silent: true });
    if (state.view !== "chat") setView("chat");
    var mode = state.mode;
    var hits = core.retrieve(question, KB, 2);
    var history = state.messages.slice();
    var userMessage = {
      id: makeId("u"),
      role: "user",
      content: question,
      mode: mode,
      createdAt: Date.now()
    };
    var assistantMessage = {
      id: makeId("a"),
      role: "assistant",
      content: "",
      mode: mode,
      question: question,
      hits: hits,
      history: history,
      status: "pending",
      createdAt: Date.now()
    };
    state.messages.push(userMessage, assistantMessage);
    els.messageInput.value = "";
    autoResizeInput();
    renderMessages();
    scrollChatToBottom("smooth");
    generateAnswer(assistantMessage.id);
  }

  function resetChat() {
    if (state.activeRequest) {
      try { state.activeRequest.abort(); } catch (error) { /* ignore */ }
      state.activeRequest = null;
    }
    state.messages.forEach(function (message) {
      if (message._timer) window.clearInterval(message._timer);
    });
    state.messages = [];
    state.busy = false;
    updateComposerState();
    els.messageInput.value = "";
    autoResizeInput();
    renderMessages();
    els.chatScroll.scrollTo({ top: 0, behavior: "smooth" });
    showToast("已开启一段新的对话");
  }

  function handleMessageListClick(event) {
    var target = event.target.closest("button");
    if (!target) return;
    if (target.hasAttribute("data-copy")) {
      var id = target.getAttribute("data-copy");
      var message = state.messages.find(function (item) { return item.id === id; });
      if (message) {
        copyText(message.content, "回答已复制");
        target.innerHTML = icon("check") + "<span>已复制</span>";
        window.setTimeout(function () {
          if (target.isConnected && target.hasAttribute("data-copy")) target.innerHTML = icon("copy") + "<span>复制</span>";
        }, 1800);
      }
      return;
    }
    if (target.hasAttribute("data-retry")) {
      var retryId = target.getAttribute("data-retry");
      var retryMessage = state.messages.find(function (item) { return item.id === retryId; });
      if (!retryMessage || state.busy) return;
      if (retryMessage.error && retryMessage.error.retryAt > Date.now()) return;
      generateAnswer(retryId);
      return;
    }
    if (target.hasAttribute("data-kb")) {
      openKnowledgeBase(target.getAttribute("data-kb"));
    }
  }

  /* ---------------------------------------------------------------- */
  /* Knowledge base                                                    */
  /* ---------------------------------------------------------------- */

  function renderKnowledgeBase() {
    var keyword = core.normalizeText(state.kbQuery);
    var items = KB.filter(function (entry) {
      if (state.kbCourse !== "all" && entry.course !== state.kbCourse) return false;
      if (!keyword) return true;
      var haystack = core.normalizeText([
        entry.title, entry.subtitle, entry.summary, entry.course,
        (entry.keywords || []).join(" "),
        (entry.sections || []).map(function (section) { return section.heading + section.text; }).join(" ")
      ].join(" "));
      return haystack.indexOf(keyword) !== -1;
    });

    if (!items.length) {
      els.kbGrid.innerHTML = '<div class="kb-empty">没有找到匹配的知识条目。试试更短的关键词，或切换到「全部」课程。</div>';
      return;
    }

    els.kbGrid.innerHTML = items.map(function (entry) {
      var index = KB.indexOf(entry) + 1;
      var courseClass = courseClasses[entry.course] || "";
      var tags = (entry.keywords || []).slice(0, 5).map(function (word) {
        return '<span class="kb-keyword">' + escapeHtml(word) + "</span>";
      }).join("");
      var sections = (entry.sections || []).map(function (section) {
        return '<div class="kb-detail-section"><strong>' + escapeHtml(section.heading) + "</strong>" + escapeHtml(section.text) + "</div>";
      }).join("");
      return '<article class="kb-card" data-kb-card="' + escapeHtml(entry.id) + '">' +
        '<div class="kb-card-top"><span class="course-tag ' + courseClass + '">' + escapeHtml(entry.course) + '</span><span class="kb-index">KB-' + String(index).padStart(2, "0") + "</span></div>" +
        "<h3>" + escapeHtml(entry.title) + "</h3>" +
        '<div class="kb-subtitle">' + escapeHtml(entry.subtitle) + "</div>" +
        '<p class="kb-summary">' + escapeHtml(entry.summary) + "</p>" +
        '<div class="kb-keywords">' + tags + "</div>" +
        '<details class="kb-detail"><summary>' + icon("book") + "查看知识片段与教学要点</summary><div class=\"kb-detail-content\">" + sections + "</div></details>" +
        "</article>";
    }).join("");
  }

  function openKnowledgeBase(id) {
    state.kbCourse = "all";
    state.kbQuery = "";
    els.kbSearch.value = "";
    $$(".filter-btn", els.kbFilters).forEach(function (button) {
      button.classList.toggle("active", button.getAttribute("data-course") === "all");
    });
    renderKnowledgeBase();
    setView("kb");
    window.requestAnimationFrame(function () {
      var card = els.kbGrid.querySelector('[data-kb-card="' + id + '"]');
      if (!card) return;
      var details = card.querySelector("details");
      if (details) details.open = true;
      card.classList.add("flash");
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(function () { card.classList.remove("flash"); }, 2000);
    });
  }

  /* ---------------------------------------------------------------- */
  /* BST lab                                                           */
  /* ---------------------------------------------------------------- */

  function stopPlayback(clearState) {
    if (state.lab.timer) {
      window.clearInterval(state.lab.timer);
      state.lab.timer = null;
    }
    state.lab.playing = false;
    if (clearState) state.lab.active = 0;
    if (!state.lab.tree) {
      els.playBtnText.textContent = "播放中序遍历";
      return;
    }
    if (state.lab.active === 0) {
      els.playBtnText.textContent = "播放中序遍历";
    } else if (state.lab.active >= state.lab.tree.count) {
      els.playBtnText.textContent = "重新播放";
    } else {
      els.playBtnText.textContent = "继续播放";
    }
  }

  function buildLabFromInput(isInitial) {
    stopPlayback(true);
    var parsed = core.parseSequence(els.seqInput.value);
    var error = "";
    if (!parsed.values.length) {
      error = "请至少输入一个整数，例如：50, 30, 70, 20, 40, 60, 80。";
    } else if (parsed.invalid.length) {
      error = "只能输入 −9999～9999 之间的整数，请检查：" + parsed.invalid.slice(0, 4).join("、") + "。";
    } else if (parsed.values.length > 12) {
      error = "一次最多演示 12 个结点，请精简序列后再试。";
    }
    if (error) {
      els.seqError.textContent = error;
      els.seqError.hidden = false;
      if (isInitial) {
        els.seqInput.value = "50, 30, 70, 20, 40, 60, 80";
      }
      return false;
    }
    els.seqError.hidden = true;
    els.seqError.textContent = "";

    var tree = core.buildBST(parsed.values);
    var layout = core.layoutBST(tree, 760);
    state.lab.tree = tree;
    state.lab.layout = layout;
    state.lab.active = 0;
    state.lab.playing = false;
    renderTree();
    updateLabReadouts();
    els.playBtnText.textContent = "播放中序遍历";
    return true;
  }

  function createSvg(tag, attributes) {
    var element = document.createElementNS(SVG_NS, tag);
    Object.keys(attributes || {}).forEach(function (key) {
      element.setAttribute(key, attributes[key]);
    });
    return element;
  }

  function renderTree() {
    var tree = state.lab.tree;
    var layout = state.lab.layout;
    var svg = els.bstSvg;
    if (!tree || !layout) return;
    svg.innerHTML = "";
    svg.setAttribute("viewBox", "0 0 " + layout.width + " " + layout.height);
    svg.setAttribute("aria-label", "包含 " + tree.count + " 个结点的二叉搜索树，中序遍历结果为：" + tree.inorder.join("、"));

    var byValue = {};
    layout.nodes.forEach(function (node) { byValue[node.value] = node; });

    var edges = [];
    (function walk(node) {
      if (!node) return;
      if (node.left) edges.push([node.value, node.left.value]);
      if (node.right) edges.push([node.value, node.right.value]);
      walk(node.left);
      walk(node.right);
    })(tree.root);

    edges.forEach(function (pair) {
      var from = byValue[pair[0]];
      var to = byValue[pair[1]];
      if (!from || !to) return;
      svg.appendChild(createSvg("line", {
        "class": "bst-edge",
        "x1": from.x,
        "y1": from.y,
        "x2": to.x,
        "y2": to.y
      }));
    });

    layout.nodes.forEach(function (node) {
      var isRoot = node.depth === 0;
      var group = createSvg("g", {
        "class": "bst-node" + (isRoot ? " root" : ""),
        "data-value": node.value,
        "data-order": node.order,
        "transform": "translate(0 0)"
      });
      group.appendChild(createSvg("circle", { "class": "bst-node-circle", "cx": node.x, "cy": node.y, "r": 25 }));
      var valueText = createSvg("text", { "class": "bst-node-value", "x": node.x, "y": node.y });
      valueText.textContent = node.value;
      group.appendChild(valueText);
      var badgeX = node.x + 17;
      var badgeY = node.y - 21;
      group.appendChild(createSvg("circle", { "class": "bst-order-badge", "cx": badgeX, "cy": badgeY, "r": 9 }));
      var orderText = createSvg("text", { "class": "bst-order-text", "x": badgeX, "y": badgeY });
      orderText.textContent = node.order;
      group.appendChild(orderText);
      svg.appendChild(group);
    });
  }

  function updateTokens() {
    var lab = state.lab;
    var tree = lab.tree;
    if (!tree) return;
    var html = [];
    tree.inorder.forEach(function (value, index) {
      var order = index + 1;
      var classes = ["token"];
      var label = String(value);
      if (lab.active > 0) {
        if (order === lab.active) classes.push("current");
        else if (order < lab.active) classes.push("visited");
        else {
          classes.push("pending");
          label = "?";
        }
      }
      if (index > 0) html.push('<span class="token-arrow" aria-hidden="true">→</span>');
      html.push('<span class="' + classes.join(" ") + '" data-order="' + order + '">' + escapeHtml(label) + "</span>");
    });
    els.tokenList.innerHTML = html.join("");
  }

  function updateTraversalVisual() {
    var lab = state.lab;
    var tree = lab.tree;
    if (!tree) return;
    $$(".bst-node", els.bstSvg).forEach(function (group) {
      var order = Number(group.getAttribute("data-order"));
      group.classList.toggle("visited", lab.active > 0 && order < lab.active);
      group.classList.toggle("current", lab.active > 0 && order === lab.active);
    });
    updateTokens();
    if (lab.active > 0 && lab.active < tree.count) {
      els.resultNote.textContent = "正在按“左 → 根 → 右”访问第 " + lab.active + " 个结点：" + tree.inorder[lab.active - 1] + "。";
    } else if (lab.active >= tree.count && tree.count > 0) {
      els.resultNote.textContent = "遍历完成：" + tree.inorder.join(" → ") + "。序列严格递增 ✓";
    } else if (tree.count > 1 && tree.height >= tree.count) {
      els.resultNote.textContent = "当前树已退化为单支链表，树高为 " + tree.height + "。查找代价会从 O(log n) 变为 O(n)。";
    } else {
      els.resultNote.textContent = "中序遍历：左子树 → 根 → 右子树。序列严格递增。";
    }
  }

  function updateLabReadouts() {
    var tree = state.lab.tree;
    if (!tree) return;
    els.metricNodes.textContent = tree.count;
    els.metricHeight.textContent = tree.height;
    els.metricOrder.textContent = "✓";
    els.resultCount.textContent = tree.count + " NODES";
    updateTraversalVisual();
  }

  function startOrPausePlayback() {
    var lab = state.lab;
    var tree = lab.tree;
    if (!tree || !tree.count) return;
    if (lab.playing) {
      stopPlayback(false);
      updateTraversalVisual();
      return;
    }
    if (lab.active >= tree.count) lab.active = 0;
    if (lab.active === 0) lab.active = 1;
    lab.playing = true;
    els.playBtnText.textContent = "暂停演示";
    updateTraversalVisual();
    lab.timer = window.setInterval(function () {
      if (!state.lab.tree) {
        stopPlayback(true);
        return;
      }
      if (state.lab.active >= state.lab.tree.count) {
        stopPlayback(false);
        updateTraversalVisual();
        return;
      }
      state.lab.active += 1;
      if (state.lab.active >= state.lab.tree.count) {
        stopPlayback(false);
      }
      updateTraversalVisual();
    }, 820);
  }

  function resetLab() {
    els.seqInput.value = "50, 30, 70, 20, 40, 60, 80";
    buildLabFromInput(false);
    showToast("已恢复默认示例");
  }

  /* ---------------------------------------------------------------- */
  /* Role prompt modal                                                 */
  /* ---------------------------------------------------------------- */

  function populatePromptModal() {
    els.promptPre.textContent = core.SYSTEM_PROMPT;
    els.modePromptGrid.innerHTML = Object.keys(MODES).map(function (key) {
      var mode = MODES[key];
      return '<div class="mode-prompt-card"><strong>' + escapeHtml(mode.label) + "</strong><p>" + escapeHtml(mode.prompt) + "</p></div>";
    }).join("");
  }

  var lastFocusedElement = null;
  function openPromptModal() {
    lastFocusedElement = document.activeElement;
    els.promptModal.hidden = false;
    window.requestAnimationFrame(function () { els.closePromptBtn.focus(); });
  }

  function closePromptModal() {
    els.promptModal.hidden = true;
    if (lastFocusedElement && typeof lastFocusedElement.focus === "function") lastFocusedElement.focus();
  }

  function fullPromptText() {
    return core.SYSTEM_PROMPT + "\n\n# 四种学习模式的附加指令\n\n" +
      Object.keys(MODES).map(function (key) { return "【" + MODES[key].label + "】\n" + MODES[key].prompt; }).join("\n\n");
  }

  /* ---------------------------------------------------------------- */
  /* Event wiring                                                      */
  /* ---------------------------------------------------------------- */

  function bindEvents() {
    $$(".nav-item").forEach(function (button) {
      button.addEventListener("click", function () {
        setView(button.getAttribute("data-view"));
      });
    });

    els.mobileMenuBtn.addEventListener("click", function () {
      els.sidebar.classList.add("open");
      els.sidebarBackdrop.classList.add("show");
    });
    els.sidebarBackdrop.addEventListener("click", closeSidebar);

    els.modeList.addEventListener("click", function (event) {
      var button = event.target.closest("[data-mode]");
      if (button) setMode(button.getAttribute("data-mode"));
    });

    $$(".suggest-card").forEach(function (card) {
      card.addEventListener("click", function () {
        if (state.busy) {
          showToast("小计正在回答，请等这次回答结束");
          return;
        }
        submitQuestion(card.getAttribute("data-question"), { mode: card.getAttribute("data-mode") });
      });
    });

    els.composer.addEventListener("submit", function (event) {
      event.preventDefault();
      submitQuestion(els.messageInput.value);
    });
    els.messageInput.addEventListener("input", autoResizeInput);
    els.messageInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        els.composer.requestSubmit();
      }
    });

    els.newChatBtn.addEventListener("click", resetChat);
    els.messageList.addEventListener("click", handleMessageListClick);

    els.openPromptBtn.addEventListener("click", openPromptModal);
    els.closePromptBtn.addEventListener("click", closePromptModal);
    els.copyPromptBtn.addEventListener("click", function () {
      copyText(fullPromptText(), "完整角色提示词已复制");
    });
    els.promptModal.addEventListener("click", function (event) {
      if (event.target === els.promptModal) closePromptModal();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !els.promptModal.hidden) closePromptModal();
    });

    els.kbSearch.addEventListener("input", function () {
      state.kbQuery = els.kbSearch.value.trim();
      renderKnowledgeBase();
    });
    els.kbFilters.addEventListener("click", function (event) {
      var button = event.target.closest("[data-course]");
      if (!button) return;
      state.kbCourse = button.getAttribute("data-course");
      $$(".filter-btn", els.kbFilters).forEach(function (item) {
        item.classList.toggle("active", item === button);
      });
      renderKnowledgeBase();
    });

    els.bstForm.addEventListener("submit", function (event) {
      event.preventDefault();
      buildLabFromInput(false);
    });
    els.playBtn.addEventListener("click", startOrPausePlayback);
    els.resetBtn.addEventListener("click", resetLab);
    els.seqInput.addEventListener("input", function () {
      els.seqError.hidden = true;
    });
  }

  function init() {
    if (els.navKbCount) els.navKbCount.textContent = String(KB.length);
    populatePromptModal();
    renderKnowledgeBase();
    setMode("teach", { silent: true });
    buildLabFromInput(true);
    bindEvents();
    updateComposerState();
    autoResizeInput();
    updateWelcomeVisibility();
  }

  init();
})();
