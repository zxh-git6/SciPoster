import type { AssetPlan, JobResult, JobType, PaperInput } from "../types.js";

type SectionMap = {
  abstract: string[];
  introduction: string[];
  methods: string[];
  results: string[];
  conclusion: string[];
  misc: string[];
};

function normalizeWhitespace(text: string): string {
  return String(text ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function truncate(text: string, max = 160): string {
  const normalized = normalizeWhitespace(text);
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max - 1)}…`;
}

function splitParagraphs(text: string): string[] {
  return normalizeWhitespace(text)
    .split(/\n{2,}/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitSentences(text: string): string[] {
  return normalizeWhitespace(text)
    .split(/(?<=[。！？.!?])\s+|\n+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function looksLikeHeading(paragraph: string): boolean {
  return paragraph.length <= 40 && !/[。！？.!?]$/.test(paragraph);
}

function sectionName(paragraph: string): keyof SectionMap | null {
  const value = paragraph.toLowerCase().replace(/\s+/g, "");
  if (value.includes("摘要") || value === "abstract") return "abstract";
  if (value.includes("引言") || value.includes("前言") || value === "introduction") return "introduction";
  if (value.includes("方法") || value.includes("材料") || value.includes("实验") || value === "methods") return "methods";
  if (value.includes("结果") || value.includes("分析") || value === "results") return "results";
  if (value.includes("结论") || value.includes("讨论") || value === "conclusion") return "conclusion";
  return null;
}

function extractSections(paper: PaperInput): SectionMap {
  const sections: SectionMap = {
    abstract: [],
    introduction: [],
    methods: [],
    results: [],
    conclusion: [],
    misc: [],
  };

  const paragraphs = splitParagraphs([paper.abstract, paper.pdfText].filter(Boolean).join("\n\n"));
  let current: keyof SectionMap = paper.abstract ? "abstract" : "misc";

  for (const paragraph of paragraphs) {
    if (looksLikeHeading(paragraph)) {
      const mapped = sectionName(paragraph);
      if (mapped) {
        current = mapped;
        continue;
      }
    }
    sections[current].push(paragraph);
  }

  if (sections.abstract.length === 0 && paper.abstract) {
    sections.abstract = splitParagraphs(paper.abstract);
  }

  return sections;
}

function collectHighlights(paper: PaperInput, sections: SectionMap): string[] {
  const explicit = (paper.highlights ?? []).map((item) => normalizeWhitespace(item)).filter(Boolean);
  if (explicit.length > 0) {
    return explicit.slice(0, 5);
  }

  const pool = [
    ...sections.abstract,
    ...sections.results,
    ...sections.conclusion,
    ...sections.methods,
    ...sections.introduction,
    ...sections.misc,
  ];

  const seen = new Set<string>();
  const output: string[] = [];
  for (const paragraph of pool) {
    for (const sentence of splitSentences(paragraph)) {
      const normalized = truncate(sentence, 140);
      if (normalized.length < 18 || seen.has(normalized)) continue;
      seen.add(normalized);
      output.push(normalized);
      if (output.length >= 5) return output;
    }
  }
  return output;
}

function firstSectionText(list: string[], fallback: string): string {
  return truncate(list.find(Boolean) ?? fallback, 220);
}

function buildAssetPlan(jobType: JobType, title: string): AssetPlan {
  if (jobType === "poster") {
    return {
      charts: ["核心指标对比图", "实验结果分组柱状图", "方法流程示意图"],
      animations: [],
      figures: [`${title} 的研究流程图`, "关键结果主图", "模型结构或实验装置示意图"],
    };
  }
  if (jobType === "slides") {
    return {
      charts: ["实验结果对比图", "消融实验图", "时间线或研究流程图"],
      animations: ["标题渐显", "结果分步展开"],
      figures: ["研究问题概览图", "方法框架图", "结果总览图"],
    };
  }
  if (jobType === "popular_article") {
    return {
      charts: ["核心发现简化图", "前后效果对比图", "研究流程漫画式图解"],
      animations: ["问题到结论的分步解释动图"],
      figures: ["封面概念图", "方法简化示意图", "结果亮点图"],
    };
  }
  return {
    charts: ["卡片式结论图", "步骤图"],
    animations: ["封面轻动效建议"],
    figures: ["封面主视觉建议", "配图方向建议"],
  };
}

function buildPosterResult(paper: PaperInput, sections: SectionMap, highlights: string[]): JobResult {
  const background = firstSectionText(sections.introduction, sections.abstract[0] ?? `${paper.title} 聚焦一个明确的科研问题。`);
  const methods = firstSectionText(sections.methods, "论文围绕问题提出了可验证的方法路径，并结合实验设计进行论证。");
  const results = firstSectionText(sections.results, highlights[0] ?? "结果部分展示了方法在关键指标上的性能表现。");
  const conclusion = firstSectionText(sections.conclusion, highlights[1] ?? "研究结论指出该工作具备明确的学术价值与应用意义。");

  return {
    jobType: "poster",
    provider: "local",
    summary: truncate(`${paper.title} 的本地海报方案已生成，覆盖研究背景、方法、关键结果与结论，可直接用于海报排版与导出。`, 180),
    outline: [
      "研究背景与问题定义",
      "数据来源与方法设计",
      "关键结果与图表建议",
      "结论、局限与未来工作",
    ],
    assets: buildAssetPlan("poster", paper.title),
    deliverables: [
      {
        name: "poster-outline.md",
        format: "markdown",
        content: [
          `# ${paper.title}`,
          "",
          "## 海报结构",
          "1. 研究背景与问题定义",
          "2. 数据与方法",
          "3. 关键结果",
          "4. 结论与启示",
          "5. 局限与未来工作",
        ].join("\n"),
      },
      {
        name: "poster-copy.md",
        format: "markdown",
        content: [
          `# ${paper.title}`,
          "",
          "## 研究背景",
          background,
          "",
          "## 方法设计",
          methods,
          "",
          "## 关键结果",
          results,
          "",
          "## 结论",
          conclusion,
          "",
          "## 亮点提炼",
          ...highlights.map((item) => `- ${item}`),
        ].join("\n"),
      },
      {
        name: "visual-plan.md",
        format: "markdown",
        content: [
          "# Visual Plan",
          "",
          "## 推荐图表",
          ...buildAssetPlan("poster", paper.title).charts.map((item) => `- ${item}`),
          "",
          "## 推荐配图",
          ...buildAssetPlan("poster", paper.title).figures.map((item) => `- ${item}`),
        ].join("\n"),
      },
    ],
    nextSteps: [
      "优先检查论文原文中是否有适合直接上板的图表与结果图。",
      "如需更正式的学术海报，可进一步补充作者、单位、参考文献与致谢区域。",
      "建议导出后人工检查标题长度与图表说明是否平衡。",
    ],
  };
}

function buildSlidesResult(paper: PaperInput, sections: SectionMap, highlights: string[]): JobResult {
  const intro = firstSectionText(sections.introduction, sections.abstract[0] ?? `${paper.title} 关注一个具体研究问题。`);
  const methods = firstSectionText(sections.methods, "作者提出了清晰的方法框架，并配套实验设计验证。");
  const results = firstSectionText(sections.results, highlights[0] ?? "实验结果展示了关键指标上的改善。");
  const conclusion = firstSectionText(sections.conclusion, highlights[1] ?? "结论总结了该工作的主要贡献与意义。");

  const slideTitles = [
    "研究背景与问题",
    "研究目标与贡献",
    "方法框架",
    "实验设计",
    "关键结果",
    "结论与讨论",
  ];

  return {
    jobType: "slides",
    provider: "local",
    summary: truncate(`${paper.title} 的组会 PPT 已生成本地初稿，包含完整汇报脉络、讲稿提示与图示建议。`, 180),
    outline: slideTitles,
    assets: buildAssetPlan("slides", paper.title),
    deliverables: [
      {
        name: "slides-outline.md",
        format: "markdown",
        content: [
          `# ${paper.title}`,
          "",
          ...slideTitles.map((item, index) => `${index + 1}. ${item}`),
        ].join("\n"),
      },
      {
        name: "speaker-notes.md",
        format: "markdown",
        content: [
          "# Speaker Notes",
          "",
          "## 研究背景与问题",
          intro,
          "",
          "## 方法框架",
          methods,
          "",
          "## 关键结果",
          results,
          "",
          "## 结论与讨论",
          conclusion,
        ].join("\n"),
      },
      {
        name: "figure-plan.md",
        format: "markdown",
        content: [
          "# Figure Plan",
          "",
          "## 推荐插图",
          ...buildAssetPlan("slides", paper.title).figures.map((item) => `- ${item}`),
          "",
          "## 推荐图表",
          ...buildAssetPlan("slides", paper.title).charts.map((item) => `- ${item}`),
          "",
          "## 讲述亮点",
          ...highlights.map((item) => `- ${item}`),
        ].join("\n"),
      },
    ],
    nextSteps: [
      "如需演示更强，可补充 1 页研究动机和 1 页局限性讨论。",
      "建议把原论文中的关键图裁切进 PPT，以增强可信度。",
      "正式汇报前请人工压缩每页文字量，保证一页一重点。",
    ],
  };
}

function buildPopularArticleResult(paper: PaperInput, sections: SectionMap, highlights: string[]): JobResult {
  const lead = firstSectionText(sections.abstract, `${paper.title} 讨论了一个具有现实意义的研究问题。`);
  const method = firstSectionText(sections.methods, "作者提出了对应的方法设计，并通过实验进行了验证。");
  const result = firstSectionText(sections.results, highlights[0] ?? "结果显示该研究在关键指标上取得了积极表现。");
  const conclusion = firstSectionText(sections.conclusion, highlights[1] ?? "这项工作为相关研究或应用提供了有价值的参考。");

  return {
    jobType: "popular_article",
    provider: "local",
    summary: truncate(`${lead} ${result}`, 180),
    outline: ["研究问题", "方法思路", "关键结果", "实际意义", "传播建议"],
    assets: buildAssetPlan("popular_article", paper.title),
    deliverables: [
      {
        name: "popular-article.md",
        format: "markdown",
        content: [
          `# 这篇论文到底讲了什么？`,
          "",
          lead,
          "",
          "## 研究问题",
          truncate(sections.introduction[0] ?? lead, 220),
          "",
          "## 方法思路",
          method,
          "",
          "## 关键结果",
          result,
          "",
          "## 这意味着什么",
          conclusion,
        ].join("\n"),
      },
      {
        name: "article-title-options.md",
        format: "markdown",
        content: [
          "# 标题备选",
          "",
          `1. 一文看懂：${truncate(paper.title, 28)}`,
          `2. 这篇研究为什么值得关注？${truncate(paper.title, 24)}`,
          `3. 从论文到科普：${truncate(paper.title, 26)}`,
        ].join("\n"),
      },
      {
        name: "chart-briefs.md",
        format: "markdown",
        content: [
          "# 图表建议",
          "",
          ...buildAssetPlan("popular_article", paper.title).charts.map((item) => `- ${item}`),
        ].join("\n"),
      },
      {
        name: "animation-briefs.md",
        format: "markdown",
        content: [
          "# 动效建议",
          "",
          ...buildAssetPlan("popular_article", paper.title).animations.map((item) => `- ${item}`),
        ].join("\n"),
      },
    ],
    nextSteps: [
      "建议结合论文原图做一版更易读的中文标注。",
      "如果需要发公众号，可进一步补导语、封面图和结尾互动问题。",
      "正式发布前建议核对术语解释是否足够通俗。",
    ],
  };
}

function buildXiaohongshuResult(paper: PaperInput, sections: SectionMap, highlights: string[]): JobResult {
  const lead = firstSectionText(sections.abstract, `${paper.title} 对一个具体科研问题给出了新的解释或方法。`);
  const result = firstSectionText(sections.results, highlights[0] ?? "结果部分呈现出较明确的改善或发现。");

  return {
    jobType: "xiaohongshu",
    provider: "local",
    summary: truncate(`${lead} ${result}`, 180),
    outline: ["标题吸引点", "问题背景", "方法亮点", "结果结论", "互动收尾"],
    assets: buildAssetPlan("xiaohongshu", paper.title),
    deliverables: [
      {
        name: "title-options.md",
        format: "markdown",
        content: [
          "# 标题备选",
          "",
          `1. 这篇论文居然在研究：${truncate(paper.title, 22)}`,
          `2. 科研人看了会点头的研究：${truncate(paper.title, 20)}`,
          `3. 一篇看懂 ${truncate(paper.title, 18)}`,
        ].join("\n"),
      },
      {
        name: "cover-copy.md",
        format: "markdown",
        content: [
          "# 封面文案",
          "",
          "主标题：这篇研究到底发现了什么？",
          `副标题：${truncate(paper.title, 30)}`,
          "封面短句备选：科研成果也可以讲得清楚又好懂",
          "视觉建议：使用论文关键词 + 清爽学术配色 + 结果主图局部裁切",
        ].join("\n"),
      },
      {
        name: "carousel-cards.md",
        format: "markdown",
        content: [
          "# 卡片内容",
          "",
          "## 卡片1",
          truncate(lead, 140),
          "",
          "## 卡片2",
          truncate(firstSectionText(sections.methods, "这项研究的重点在于方法路径和验证方式。"), 140),
          "",
          "## 卡片3",
          truncate(result, 140),
          "",
          "## 卡片4",
          truncate(firstSectionText(sections.conclusion, "这项工作的意义在于为相关问题提供了更清晰的研究参考。"), 140),
        ].join("\n"),
      },
      {
        name: "hashtags.md",
        format: "markdown",
        content: [
          "# 标签建议",
          "",
          "核心标签：#论文解读 #科研分享 #学术海报",
          "扩展标签：#研究方法 #数据分析 #学术表达",
          "推荐组合：#科研分享 #论文解读 #研究成果传播",
        ].join("\n"),
      },
      {
        name: "xiaohongshu-post.md",
        format: "markdown",
        content: [
          "# 正文草稿",
          "",
          lead,
          "",
          "这项研究最值得看的地方，是它把问题、方法和结果串得比较完整。",
          result,
          "",
          "如果你最近也在关注类似方向，这篇论文很适合拿来快速建立整体理解。",
        ].join("\n"),
      },
    ],
    nextSteps: [
      "建议配合论文中的结果图做 3 到 4 张卡片式可视化。",
      "正式发布前请人工压缩每段字数，增强移动端阅读感。",
      "如需更像小红书风格，可再补一版更口语化文案。",
    ],
  };
}

export async function runLocalProvider(jobType: JobType, paper: PaperInput): Promise<JobResult> {
  const sections = extractSections(paper);
  const highlights = collectHighlights(paper, sections);

  if (jobType === "poster") {
    return buildPosterResult(paper, sections, highlights);
  }
  if (jobType === "slides") {
    return buildSlidesResult(paper, sections, highlights);
  }
  if (jobType === "popular_article") {
    return buildPopularArticleResult(paper, sections, highlights);
  }
  return buildXiaohongshuResult(paper, sections, highlights);
}
