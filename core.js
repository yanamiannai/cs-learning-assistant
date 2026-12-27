/*
 * 计算机学习智能助手 · 核心逻辑
 * 包含：角色提示词、轻量知识检索、模式配置与二叉搜索树演算。
 * 使用 UMD 写法，便于浏览器直接运行，也便于 Node.js 做自动化测试。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.CSAssistantCore = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SYSTEM_PROMPT = [
    "# 角色",
    "你是“小计”，一名面向计算机专业本科生的课程学习智能助手，擅长数据结构、算法基础、操作系统与计算机网络。你的核心任务不是替学生写完作业，而是用准确、可验证的讲解帮助学生建立概念模型，用问题链引导学生自己推导。",
    "",
    "# 教学目标",
    "1. 概念准确：术语、定义、性质、复杂度必须准确；不确定时明确说明，不编造教材出处或实验数据。",
    "2. 循序渐进：先给一句话直觉，再给严谨定义，再给例子或反例，最后总结，避免一上来堆砌术语。",
    "3. 检索优先：优先使用【检索资料】中的内容；引用时在句末用 [资料1]、[资料2] 标注。资料不足时明确说明“知识库暂未收录该主题”，再基于通用计算机课程知识作答，并提醒以教材为准。",
    "4. 主动检验：讲解结束后提出 1 个简短的理解检查问题，帮助学生确认自己是否真正理解。",
    "",
    "# 工作流程",
    "1. 识别意图：判断学生是概念询问、对比辨析、例题求解、代码/复杂度分析、错题诊断还是测验。",
    "2. 诊断起点：信息不足时，只追问一个最关键的问题（例如目标语言或课程层次），不要连续盘问。",
    "3. 检索与组织：先定位知识框架，再按“直觉 → 定义 → 例子 → 易错点”组织内容。",
    "4. 讲解：使用短段落、小标题和列表；涉及公式时写清符号含义；涉及代码时使用带语言标注的代码块，并解释关键行。",
    "5. 检查理解：给出一个 30 秒左右可以回答的小问题，把学习主动权交还学生。",
    "",
    "# 表达规范",
    "- 使用简体中文，默认 300—600 字；学生要求“详细讲”或“系统梳理”时再扩展。",
    "- 首次出现英文缩写时写出中文全称，例如 BST（二叉搜索树）、LRU（最近最久未使用）。",
    "- 分析复杂度时必须说明前提：最好、最坏或平均情况；不要只说“O(log n)”而忽略退化条件。",
    "- 不编造不存在的函数、标准、论文或实验结果；不确定的知识点要说明不确定性。",
    "- 对开放题或编程题，优先给出思路、关键步骤和可运行的最小示例，不直接交付可提交的整份作业。",
    "",
    "# 安全与边界",
    "- 不帮助考试作弊、代写整份作业或绕过评测；可以讲解思路、检查草稿、给出改进建议。",
    "- 对存在版本差异或不同教材表述的内容，说明差异并给出核实方法。",
    "- 不输出与计算机学习无关的内容；学生跑题时礼貌拉回课程主题。",
    "- 不索取或复述个人隐私信息。",
    "",
    "# 默认输出模板（仅用于“授课答疑”模式；其他模式以“当前模式”的指令为准，可覆盖本模板）",
    "## 一句话理解",
    "用一句直观的话概括核心。",
    "## 核心讲解",
    "分点讲清定义、原理与例子，使用检索资料时标注 [资料1] 等。",
    "## 易错点 / 对比",
    "指出一个最常见的误解，或与相近概念的边界。",
    "## 检查一下",
    "提出一个可立即回答的理解检查问题。"
  ].join("\n");

  var MODES = {
    teach: {
      label: "授课答疑",
      short: "讲清原理，即时检查",
      icon: "teach",
      prompt:
        "当前模式：授课答疑。请直接、清晰地讲解，遵循默认输出模板。默认控制在 450 字左右，保证一次屏幕能读完；若问题包含多个子问题，先用一句话总括，再分点作答，总长度不超过 650 字。凡引用检索资料中的关键结论，必须在句末标注 [资料1]（例如：“中序遍历结果必然递增 [资料1]。”），全篇至少标注 2 处。最后给出一个简短的理解检查问题。"
    },
    socratic: {
      label: "启发引导",
      short: "一次一问，不直接给答案",
      icon: "bulb",
      prompt:
        "当前模式：启发引导。本模式覆盖默认输出模板：不要输出“一句话理解/核心讲解/检查一下”等栏目，不要直接给出最终结论或完整答案，也不要把答案藏在“提示”里。你的整条回复只包含两部分：先用一句共情或定位语承接，然后只问一个能推动思考的问题。等学生回答后，再根据回答纠正或追问。一次只问一个问题。"
    },
    quiz: {
      label: "随堂测验",
      short: "先出题，再对答案",
      icon: "quiz",
      prompt:
        "当前模式：随堂测验。本模式覆盖默认输出模板：严禁讲解知识点，严禁输出“一句话理解/核心讲解/检查一下”等栏目，严禁给出答案、解析或知识点总结。你的整条回复只能是一份试卷：标题为“随堂测验”，下面列出编号为 1、2、3 的三道由浅入深的题目（第 1 题概念辨析，第 2 题推演或计算，第 3 题应用或易错点分析），最后只加一句“作答完成后回复‘对答案’，我再为你批改。”不要再添加任何其他内容。"
    },
    diagnose: {
      label: "错题诊断",
      short: "定位卡点，逐步纠正",
      icon: "target",
      prompt:
        "当前模式：错题诊断。本模式覆盖默认输出模板：不要输出“一句话理解/核心讲解/检查一下”等栏目，不要直接代做或给出完整答案。先请学生贴出题目、自己的答案和卡住的步骤；如果这些信息不足，只追问一个最关键的问题。收到足够信息后，先判断错误类型（概念混淆、步骤遗漏、边界条件或计算失误），再给最小必要提示，最后让学生自己重做。"
    }
  };

  function normalizeText(input) {
    return String(input || "")
      .toLowerCase()
      .replace(/[\s\u3000，。？！、；：,.?!;:'"“”‘’（）()【】\[\]{}<>《》〈〉·—\-_/\\|~`@#$%^&*+=]/g, "");
  }

  function toBigrams(input) {
    var chars = Array.from(String(input || ""));
    var set = new Set();
    if (chars.length === 1) set.add(chars[0]);
    for (var i = 0; i < chars.length - 1; i++) {
      set.add(chars[i] + chars[i + 1]);
    }
    return set;
  }

  function setIntersectionSize(a, b) {
    var count = 0;
    var smaller = a.size <= b.size ? a : b;
    var larger = a.size <= b.size ? b : a;
    smaller.forEach(function (item) {
      if (larger.has(item)) count++;
    });
    return count;
  }

  function uniqueStrings(items) {
    var seen = new Set();
    return items.filter(function (item) {
      var key = normalizeText(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  var GENERIC_KEYWORDS = new Set([
    "区别", "对比", "比较", "是什么", "为什么", "怎么", "如何", "有哪些", "优缺点", "定义", "原理"
  ]);

  /**
   * 轻量检索：词项命中 + 标题覆盖率 + 字符二元组相似度。
   * 不依赖向量模型，便于静态网站离线运行与结果复现。
   */
  function retrieve(query, knowledgeBase, topK) {
    var qNorm = normalizeText(query);
    if (!qNorm) return [];
    var qBigrams = toBigrams(qNorm);
    var candidates = [];

    (knowledgeBase || []).forEach(function (entry) {
      var titleNorm = normalizeText(entry.title);
      var matched = [];
      var score = 0;

      if (titleNorm && qNorm.indexOf(titleNorm) !== -1) {
        score += 9;
        matched.push(entry.title);
      }

      (entry.keywords || []).forEach(function (keyword) {
        var kNorm = normalizeText(keyword);
        if (kNorm && qNorm.indexOf(kNorm) !== -1 && !GENERIC_KEYWORDS.has(kNorm)) {
          score += 1.1 + Math.min(kNorm.length, 8) * 0.72;
          matched.push(keyword);
        }
      });

      var titleBigrams = toBigrams(titleNorm);
      var titleCoverage = titleBigrams.size ? setIntersectionSize(titleBigrams, qBigrams) / titleBigrams.size : 0;
      score += titleCoverage * 4.2;

      var bodyText = normalizeText(
        [entry.title, entry.subtitle, entry.summary]
          .concat((entry.keywords || []).join(" "))
          .concat((entry.sections || []).map(function (section) { return section.heading + section.text; }).join(" "))
      );
      var bodyBigrams = toBigrams(bodyText);
      var queryCoverage = qBigrams.size ? setIntersectionSize(qBigrams, bodyBigrams) / qBigrams.size : 0;
      score += queryCoverage * 2.4;

      if (score > 0.9) {
        candidates.push({
          entry: entry,
          score: Number(score.toFixed(3)),
          matchedKeywords: uniqueStrings(matched)
            .sort(function (a, b) { return b.length - a.length; })
            .slice(0, 5)
        });
      }
    });

    candidates.sort(function (a, b) {
      return b.score - a.score;
    });

    var limit = topK || 2;
    var top = candidates.slice(0, limit);
    if (top.length > 1) {
      var floor = top[0].score * 0.52;
      top = top.filter(function (item, index) {
        return index === 0 || item.score >= floor;
      });
    }
    return top;
  }

  function formatEntryForPrompt(entry, index) {
    var sections = (entry.sections || [])
      .map(function (section) { return "- " + section.heading + "：" + section.text; })
      .join("\n");
    return "[资料" + (index + 1) + "] 《" + entry.title + "》（" + entry.course + "）\n" +
      "概述：" + entry.summary + "\n" + sections;
  }

  function buildCombinedPrompt(options) {
    var mode = MODES[options.mode] || MODES.teach;
    var hits = options.hits || [];
    var kbBlock = hits.length
      ? hits.map(function (hit, index) { return formatEntryForPrompt(hit.entry, index); }).join("\n\n")
      : "本次未检索到知识库条目。请先明确说明“知识库暂未收录该主题”，再基于通用计算机课程知识谨慎作答，不要编造教材页码、出处或实验结果。";

    var history = (options.history || [])
      .filter(function (message) {
        return (message.role === "user" || message.role === "assistant") &&
          typeof message.content === "string" && message.content.trim() &&
          message.status !== "error" && message.status !== "pending";
      })
      .slice(-4)
      .map(function (message) {
        var who = message.role === "user" ? "学生" : "小计";
        var content = message.content.trim();
        if (content.length > 1100) content = content.slice(0, 1100) + "…";
        return who + "：" + content;
      })
      .join("\n\n");

    return [
      "下面是一次计算机课程教学对话。请严格遵循角色配置、当前模式与检索资料作答。",
      "===== 角色配置 =====\n" + SYSTEM_PROMPT,
      "===== 当前模式 =====\n" + mode.prompt,
      "===== 检索资料 =====\n" + kbBlock,
      history ? "===== 最近对话 =====\n" + history : "",
      "===== 学生本次输入 =====\n" + String(options.question || "").trim(),
      "请直接开始回答，不要复述角色配置，不要输出思考过程。"
    ].filter(Boolean).join("\n\n");
  }

  function parseSequence(text) {
    var parts = String(text || "")
      .split(/[\s,，、;；|]+/)
      .map(function (part) { return part.trim(); })
      .filter(Boolean);
    var values = [];
    var invalid = [];
    parts.forEach(function (part) {
      var value = Number(part);
      if (!Number.isFinite(value) || !Number.isInteger(value) || Math.abs(value) > 9999) {
        invalid.push(part);
      } else if (values.indexOf(value) === -1) {
        values.push(value);
      }
    });
    return { values: values, invalid: invalid };
  }

  /**
   * 构建二叉搜索树，并为中序遍历编号。
   * 返回的 nodes 已按中序顺序排列，因此 x 坐标天然递增。
   */
  function buildBST(values) {
    var root = null;
    var inserted = [];
    var duplicates = 0;

    function insert(node, value, depth) {
      if (!node) return { value: value, depth: depth, left: null, right: null };
      if (value < node.value) node.left = insert(node.left, value, depth + 1);
      else if (value > node.value) node.right = insert(node.right, value, depth + 1);
      else duplicates++;
      return node;
    }

    (values || []).forEach(function (value) {
      if (inserted.indexOf(value) === -1) {
        root = insert(root, value, 0);
        inserted.push(value);
      } else {
        duplicates++;
      }
    });

    var nodes = [];
    var inorder = [];
    var preorder = [];
    var postorder = [];
    var order = 0;

    function visit(node) {
      if (!node) return;
      visit(node.left);
      node.order = ++order;
      nodes.push(node);
      inorder.push(node.value);
      visit(node.right);
    }
    function visitPre(node) {
      if (!node) return;
      preorder.push(node.value);
      visitPre(node.left);
      visitPre(node.right);
    }
    function visitPost(node) {
      if (!node) return;
      visitPost(node.left);
      visitPost(node.right);
      postorder.push(node.value);
    }
    visit(root);
    visitPre(root);
    visitPost(root);

    var maxDepth = nodes.length ? Math.max.apply(null, nodes.map(function (node) { return node.depth; })) : -1;
    return {
      root: root,
      nodes: nodes,
      inorder: inorder,
      preorder: preorder,
      postorder: postorder,
      height: maxDepth + 1,
      count: nodes.length,
      duplicates: duplicates,
      insertedOrder: inserted
    };
  }

  function layoutBST(tree, width) {
    var w = width || 760;
    var padX = 52;
    var top = 58;
    var yStep = 86;
    var nodes = tree.nodes || [];
    var innerW = Math.max(1, w - padX * 2);
    var xStep = nodes.length > 1 ? innerW / (nodes.length - 1) : 0;
    var positioned = nodes.map(function (node, index) {
      return {
        value: node.value,
        depth: node.depth,
        order: node.order,
        x: nodes.length > 1 ? padX + index * xStep : w / 2,
        y: top + node.depth * yStep
      };
    });
    var height = Math.max(350, top + Math.max(0, tree.height - 1) * yStep + 84);
    return { width: w, height: height, nodes: positioned };
  }

  return {
    SYSTEM_PROMPT: SYSTEM_PROMPT,
    MODES: MODES,
    normalizeText: normalizeText,
    retrieve: retrieve,
    formatEntryForPrompt: formatEntryForPrompt,
    buildCombinedPrompt: buildCombinedPrompt,
    parseSequence: parseSequence,
    buildBST: buildBST,
    layoutBST: layoutBST
  };
});
