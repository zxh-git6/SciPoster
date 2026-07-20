import type { AssetPlan, JobResult, JobType, PaperInput } from "../types.js";

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function truncate(text: string, max = 140): string {
  const normalized = normalizeWhitespace(text);
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max - 1)}…`;
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split(/(?<=[。！？!?\.])\s+|\n+/)
    .map((item) => normalizeWhitespace(item))
    .filter(Boolean);
}

function firstMeaningfulSentences(paper: PaperInput): string[] {
  const sources = [paper.abstract ?? "", paper.pdfText ?? ""].map(normalizeWhitespace).filter(Boolean);
  for (const source of sources) {
    const sentences = splitSentences(source);
    if (sentences.length > 0) return sentences;
  }
  return [];
}

function buildAssetPlan(jobType: JobType, paper: PaperInput): AssetPlan {
  const title = normalizeWhitespace(paper.title);
  if (jobType === "poster") {
    return {
      charts: ["关键结果对比图", "方法流程图"],
      animations: [],
      figures: [`${title} 的核心结构图`, "实验结果主图"],
    };
  }
  if (jobType === "slides") {
    return {
      charts: ["实验指标对比图", "时间线或流程图"],
      animations: ["标题渐显", "结果逐步展开"],
      figures: [`${title} 的方法总览图`],
    };
  }
  if (jobType === "popular_article") {
    return {
      charts: ["核心指标前后对比图", "研究流程简化图"],
      animations: ["研究问题到结果的动态解释图"],
      figures: ["论文中的方法框架图", "论文中的实验结果图", "适合作为头图的概念示意图"],
    };
  }
  return {
    charts: ["卡片式结果图"],
    animations: ["封面轻动效"],
    figures: ["适合作为封面的论文原图"],
  };
}

function buildPopularArticlePackage(paper: PaperInput): JobResult {
  const title = normalizeWhitespace(paper.title);
  const sentences = firstMeaningfulSentences(paper);
  const lead = sentences[0] || "这篇论文试图解决一个具有明确现实价值的问题。";
  const method = sentences[1] || "作者围绕问题提出了一个可验证的方法框架，并给出了对应实验设计。";
  const result = sentences[2] || "从现有信息来看，这项研究在关键指标或流程效率上带来了积极改进。";
  const conclusion = sentences[3] || "如果把它讲给公众号读者，重点不在公式，而在它解决了什么问题、为什么有效、意味着什么。";
  const highlights = (paper.highlights ?? []).map(normalizeWhitespace).filter(Boolean).slice(0, 4);

  const titleOptions = [
    `这篇论文到底解决了什么问题？一文看懂《${title}》`,
    `把论文讲明白：${truncate(title, 28)}`,
    `适合公众号发布的论文解读：${truncate(title, 24)}`,
    `${truncate(title, 22)}，它真正的创新点在哪里？`,
    "从研究问题到实验结论，快速读懂这篇论文",
  ];

  const articleLines = [
    `# ${titleOptions[0]}`,
    "",
    `${lead} 如果把原论文直接搬到公众号里，很多读者会在第一屏就失去耐心。更适合传播的写法，是先讲清楚“这项研究为什么值得看”，再拆解它的方法、创新点和实际意义。`,
    "",
    "## 这篇论文在研究什么",
    "",
    `这项研究围绕《${title}》展开，核心关注点可以概括为：${truncate(lead, 110)}`,
    "对公众号读者来说，最值得先理解的不是公式，而是研究想解决的真实问题，以及它为什么比已有方案更进一步。",
    "",
    "## 作者的方法做了什么",
    "",
    method,
    "如果用更适合公众号的表达，这一步可以理解为：作者把复杂的学术流程拆成了一个更可验证、更可落地的方法链路。",
    "",
    "## 这篇论文的创新点",
    "",
    ...(highlights.length > 0
      ? highlights.map((item) => `- ${truncate(item, 120)}`)
      : [
          "- 创新点通常集中在问题建模、方法设计或实验验证方式上。",
          "- 从现有信息看，这篇论文的价值在于提出了更清晰的解决路径，并给出了实验支撑。",
        ]),
    "",
    "## 结果应该怎么给读者讲",
    "",
    result,
    "公众号表达上，建议避免直接堆指标，而是先说明这些指标意味着什么，再配一张结果图或对比图，读者更容易理解。",
    "",
    "## 这项研究有什么实际意义",
    "",
    conclusion,
    "如果这项研究能够提升效率、增强准确性、降低成本，或者帮助理解某个重要现象，它就具备较强的科普传播价值。",
    "",
    "## 发布时可以怎么配图",
    "",
    "建议优先使用论文原文中的方法框架图、结果对比图、示意图作为正文插图；如果原图信息过密，可以截取关键局部，再配一句通俗解释。",
    "",
    "## 一句话总结",
    "",
    "这篇论文最值得传播的点，在于它试图用更清晰的方法回答一个明确问题，并通过实验给出支撑证据。围绕这条主线改写后，就能形成一篇更适合微信公众号发布的图文解读。",
  ];

  return {
    jobType: "popular_article",
    provider: "stub",
    summary: truncate(`${lead} ${result}`, 180),
    outline: [
      "这篇论文在研究什么",
      "作者的方法做了什么",
      "创新点在哪里",
      "结果应该怎样讲给非专业读者",
      "配图与发布建议",
    ],
    assets: buildAssetPlan("popular_article", paper),
    deliverables: [
      {
        name: "popular-article.md",
        format: "markdown",
        content: articleLines.join("\n"),
      },
      {
        name: "article-title-options.md",
        format: "markdown",
        content: ["# 标题备选", "", ...titleOptions.map((item, index) => `${index + 1}. ${item}`)].join("\n"),
      },
      {
        name: "chart-briefs.md",
        format: "markdown",
        content: [
          "# 图表建议",
          "",
          "## 1. 研究问题与解决路径图",
          "- 用一张流程图说明“问题背景 -> 作者方法 -> 实验验证 -> 结论”。",
          "",
          "## 2. 关键结果对比图",
          "- 如果论文里有指标提升，建议截取原论文结果图，再补一条中文解释。",
          "",
          "## 3. 方法框架简化图",
          "- 适合取自论文原图，裁掉过密文字，保留关键模块。",
        ].join("\n"),
      },
      {
        name: "animation-briefs.md",
        format: "markdown",
        content: [
          "# 动效建议",
          "",
          "- 头图可以做轻微渐变和卡片浮层，不要做复杂炫技动画。",
          "- 如果后续做 H5 版，可以让“研究问题 -> 方法 -> 结果”三段依次显现。",
          "- 论文配图建议以静态截图为主，保证公众号内加载稳定。",
        ].join("\n"),
      },
    ],
    nextSteps: [
      "如果后续补齐论文全文，可以进一步把方法细节和实验数据改写得更准确。",
      "优先检查 extracted-paper-assets 中的配图是否适合直接发布。",
      "如果原图中文字过小，建议裁切局部并补一行中文解释。",
    ],
  };
}

function buildGenericStub(jobType: JobType, paper: PaperInput): JobResult {
  const outlineMap: Record<JobType, string[]> = {
    poster: ["研究背景与问题定义", "方法流程与实验设计", "核心结果与结论", "局限性与未来工作"],
    slides: ["问题背景", "方法与实验设置", "核心结果", "讨论与组会提问点"],
    popular_article: ["论文概览", "研究问题", "关键结果", "传播价值"],
    xiaohongshu: ["吸引点击的标题", "图文卡片提纲", "结尾互动与标签"],
  };

  return {
    jobType,
    provider: "stub",
    summary: `${paper.title} 的 ${jobType} 内容已经生成一版可继续加工的结构化结果。`,
    outline: outlineMap[jobType],
    assets: buildAssetPlan(jobType, paper),
    deliverables: [
      {
        name: `${jobType}-draft.md`,
        format: "markdown",
        content: [
          `# ${paper.title}`,
          "",
          `生成类型: ${jobType}`,
          "",
          `摘要: ${paper.abstract ?? "待补充论文摘要"}`,
          "",
          "## 提纲",
          ...outlineMap[jobType].map((item) => `- ${item}`),
        ].join("\n"),
      },
    ],
    nextSteps: [
      "接入更完整的论文解析与渲染链路。",
      "替换为真实模型输出，或继续补强本地生成模板。",
      "增加更多可下载的交付格式。",
    ],
  };
}

export async function runStubProvider(jobType: JobType, paper: PaperInput): Promise<JobResult> {
  if (jobType === "popular_article") {
    return buildPopularArticlePackage(paper);
  }
  return buildGenericStub(jobType, paper);
}
