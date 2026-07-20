<script setup lang="ts">
import { computed, onMounted, reactive } from "vue";

type JobType = "poster" | "slides" | "popular_article" | "xiaohongshu";
type LanguageCode = "zh-CN" | "en";

type AuthUser = {
  userId: string;
  email?: string;
  username: string;
};

type Deliverable = {
  name: string;
  format: string;
  content: string;
  downloadUrl?: string;
};

type JobResult = {
  jobType: JobType;
  provider: string;
  summary: string;
  outline: string[];
  assets: {
    charts: string[];
    animations: string[];
    figures: string[];
  };
  deliverables: Deliverable[];
  nextSteps: string[];
};

const apiBase = "http://localhost:8787";
const storageKey = "sciposter-vue-session";

const features: Array<{
  type: JobType;
  title: string;
  subtitle: string;
  description: string;
  image: string;
}> = [
  {
    type: "poster",
    title: "Academic Poster",
    subtitle: "论文海报生成",
    description: "从论文内容自动提炼结构、规划版式，并生成适合正式学术会议的海报草稿。",
    image: "/poster.png",
  },
  {
    type: "slides",
    title: "Slide Deck",
    subtitle: "组会 PPT 生成",
    description: "适合组会、答辩和项目汇报，自动生成大纲、要点与讲述结构。",
    image: "/slides.png",
  },
  {
    type: "popular_article",
    title: "Popular Article",
    subtitle: "科普推文生成",
    description: "把论文转成适合公众号与大众传播的图文内容与图表建议。",
    image: "/popular_article.png",
  },
  {
    type: "xiaohongshu",
    title: "Red Note",
    subtitle: "小红书内容生成",
    description: "生成更具传播力的标题、卡片结构和封面文案，同时保持科研可信度。",
    image: "/redbook.png",
  },
];

const state = reactive({
  authenticated: false,
  showAuth: false,
  authMode: "login" as "login" | "register",
  token: "",
  user: null as AuthUser | null,
  selectedJob: "poster" as JobType,
  selectedLanguage: "zh-CN" as LanguageCode,
  prompt: "",
  fileName: "",
  file: null as File | null,
  credits: {
    balance: 0,
    available: 0,
  },
  history: [] as Array<{ jobId: string; title: string; jobType: JobType; createdAt: string }>,
  currentStages: [] as Array<{ label: string; status: "done" | "active" | "pending" }>,
  currentPercent: 0,
  generating: false,
  result: null as JobResult | null,
  authFeedback: "",
  backendOk: false,
});

const loginForm = reactive({
  account: "",
  password: "",
});

const registerForm = reactive({
  email: "",
  username: "",
  password: "",
});

const selectedFeature = computed(() => features.find((item) => item.type === state.selectedJob) ?? features[0]);
const exportHref = computed(() => {
  const file = state.result?.deliverables.find((item) => item.downloadUrl);
  return file?.downloadUrl ? `${apiBase}${file.downloadUrl}` : "";
});
const previewHref = computed(() => {
  const file = state.result?.deliverables.find((item) => item.format === "html" && item.downloadUrl);
  return file?.downloadUrl ? `${apiBase}${file.downloadUrl}` : "";
});

function resetProgress() {
  state.currentStages = [
    { label: "任务接收", status: "pending" },
    { label: "论文解析", status: "pending" },
    { label: "内容规划", status: "pending" },
    { label: "结果渲染", status: "pending" },
  ];
  state.currentPercent = 0;
}

function updateProgress(activeIndex: number, percent: number, doneAll = false) {
  state.currentStages = state.currentStages.map((stage, index) => ({
    ...stage,
    status: doneAll ? "done" : index < activeIndex ? "done" : index === activeIndex ? "active" : "pending",
  }));
  state.currentPercent = percent;
}

async function readJson<T>(input: Promise<Response>): Promise<T> {
  const response = await input;
  return (await response.json()) as T;
}

async function checkHealth() {
  try {
    const response = await fetch(`${apiBase}/health`);
    state.backendOk = response.ok;
  } catch {
    state.backendOk = false;
  }
}

async function refreshOverview() {
  if (!state.user) return;
  const credits = await readJson<any>(fetch(`${apiBase}/api/credits/${state.user.userId}`));
  const history = await readJson<any>(fetch(`${apiBase}/api/jobs/history/${state.user.userId}`));
  if (credits.ok && credits.account) {
    state.credits.balance = credits.account.balance;
    state.credits.available = credits.account.available;
  }
  if (history.ok && history.history) {
    state.history = history.history;
  }
}

async function restoreSession() {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as { token: string; user: AuthUser };
    const result = await readJson<any>(
      fetch(`${apiBase}/api/auth/me`, {
        headers: {
          Authorization: `Bearer ${parsed.token}`,
        },
      }),
    );
    if (result.ok && result.user) {
      state.authenticated = true;
      state.token = parsed.token;
      state.user = result.user;
      await refreshOverview();
      return;
    }
  } catch {
    // ignore and clear below
  }
  localStorage.removeItem(storageKey);
}

function saveSession(token: string, user: AuthUser) {
  localStorage.setItem(storageKey, JSON.stringify({ token, user }));
}

function logout() {
  localStorage.removeItem(storageKey);
  state.authenticated = false;
  state.user = null;
  state.token = "";
  state.history = [];
  state.result = null;
  state.prompt = "";
  state.file = null;
  state.fileName = "";
  resetProgress();
}

async function login() {
  state.authFeedback = "";
  const result = await readJson<any>(
    fetch(`${apiBase}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        account: loginForm.account,
        password: loginForm.password,
      }),
    }),
  );
  if (!result.ok || !result.token || !result.user) {
    state.authFeedback = typeof result.error === "string" ? result.error : "登录失败";
    return;
  }
  state.authenticated = true;
  state.token = result.token;
  state.user = result.user;
  state.showAuth = false;
  saveSession(result.token, result.user);
  await refreshOverview();
}

async function register() {
  state.authFeedback = "";
  const result = await readJson<any>(
    fetch(`${apiBase}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: registerForm.email,
        username: registerForm.username,
        password: registerForm.password,
      }),
    }),
  );
  if (!result.ok || !result.token || !result.user) {
    state.authFeedback = typeof result.error === "string" ? result.error : "注册失败";
    return;
  }
  state.authenticated = true;
  state.token = result.token;
  state.user = result.user;
  state.showAuth = false;
  saveSession(result.token, result.user);
  await refreshOverview();
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  state.file = file;
  state.fileName = file?.name ?? "";
}

async function generate() {
  if (!state.user) {
    state.showAuth = true;
    return;
  }
  if (!state.prompt.trim() && !state.file) {
    state.result = {
      jobType: state.selectedJob,
      provider: "local",
      summary: "请先输入需求或上传论文文件。",
      outline: [],
      assets: { charts: [], animations: [], figures: [] },
      deliverables: [],
      nextSteps: [],
    };
    return;
  }

  state.generating = true;
  state.result = null;
  resetProgress();

  const frames = [
    { step: 0, percent: 12, delay: 200 },
    { step: 1, percent: 36, delay: 700 },
    { step: 2, percent: 64, delay: 1200 },
    { step: 3, percent: 88, delay: 1700 },
  ];
  frames.forEach((frame) => {
    window.setTimeout(() => updateProgress(frame.step, frame.percent), frame.delay);
  });

  try {
    let response: any;
    if (state.file) {
      const formData = new FormData();
      formData.set("userId", state.user.userId);
      formData.set("jobType", state.selectedJob);
      formData.set("title", state.fileName || `${selectedFeature.value.title} request`);
      formData.set("pdfText", state.prompt);
      formData.set("language", state.selectedLanguage);
      formData.set("paperFile", state.file);
      response = await readJson<any>(
        fetch(`${apiBase}/api/jobs`, {
          method: "POST",
          body: formData,
        }),
      );
    } else {
      response = await readJson<any>(
        fetch(`${apiBase}/api/jobs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: state.user.userId,
            jobType: state.selectedJob,
            paper: {
              title: state.prompt.slice(0, 60) || `${selectedFeature.value.title} request`,
              abstract: state.prompt,
              pdfText: state.prompt,
              audience: "academic audience",
              language: state.selectedLanguage,
            },
          }),
        }),
      );
    }

    if (!response.ok || !response.result?.job) {
      throw new Error(typeof response.error === "string" ? response.error : "生成失败");
    }

    updateProgress(3, 100, true);
    state.result = response.result.job as JobResult;
    await refreshOverview();
  } catch (error) {
    state.result = {
      jobType: state.selectedJob,
      provider: "local",
      summary: error instanceof Error ? error.message : "生成失败",
      outline: [],
      assets: { charts: [], animations: [], figures: [] },
      deliverables: [],
      nextSteps: [],
    };
  } finally {
    state.generating = false;
  }
}

function scrollToWorkspace() {
  window.document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth" });
}

onMounted(async () => {
  resetProgress();
  await checkHealth();
  await restoreSession();
});
</script>

<template>
  <div class="page">
    <header class="topbar">
      <div class="brand">
        <img src="/sciposter-logo.png" alt="SciPoster" />
        <div>
          <strong>SciPoster</strong>
          <span>Research Content Studio</span>
        </div>
      </div>
      <nav class="nav">
        <a href="#hero">Home</a>
        <a href="#capabilities">Capabilities</a>
        <a href="#workspace">Workspace</a>
      </nav>
      <div class="top-actions">
        <button class="ghost" @click="state.showAuth = true">{{ state.authenticated ? "Account" : "Login / Register" }}</button>
        <button class="primary" @click="scrollToWorkspace">Launch Workspace</button>
      </div>
    </header>

    <main>
      <section id="hero" class="hero">
        <div class="hero-copy">
          <div class="eyebrow">AI for Academic Output</div>
          <h1>Turn one paper into polished academic deliverables.</h1>
          <p>
            SciPoster is built for researchers who need a beautiful workflow from paper upload to poster,
            slides, public-facing article and red-note style communication.
          </p>
          <div class="hero-buttons">
            <button class="primary" @click="scrollToWorkspace">
              Start Designing
            </button>
            <button class="ghost" @click="state.showAuth = true">Open Account</button>
          </div>
        </div>

        <div class="hero-grid">
          <article v-for="feature in features" :key="feature.type" class="masonry-card">
            <img :src="feature.image" :alt="feature.title" />
            <div class="masonry-copy">
              <span>{{ feature.subtitle }}</span>
              <strong>{{ feature.title }}</strong>
            </div>
          </article>
        </div>
      </section>

      <section id="capabilities" class="capabilities">
        <div class="section-head">
          <span>What you can generate</span>
          <h2>Four focused workflows, one elegant system.</h2>
        </div>

        <div class="capability-grid">
          <article v-for="feature in features" :key="feature.type" class="capability-card">
            <img :src="feature.image" :alt="feature.title" />
            <div>
              <h3>{{ feature.subtitle }}</h3>
              <p>{{ feature.description }}</p>
            </div>
          </article>
        </div>
      </section>

      <section id="workspace" class="workspace">
        <aside class="sidebar">
          <div class="sidebar-head">
            <strong>Workspace</strong>
            <span>{{ state.backendOk ? "Backend Ready" : "Backend Offline" }}</span>
          </div>

          <div class="tool-list">
            <button
              v-for="feature in features"
              :key="feature.type"
              class="tool-item"
              :class="{ active: state.selectedJob === feature.type }"
              @click="state.selectedJob = feature.type"
            >
              <img :src="feature.image" :alt="feature.title" />
              <div>
                <strong>{{ feature.subtitle }}</strong>
                <span>{{ feature.title }}</span>
              </div>
            </button>
          </div>

          <div class="history">
            <div class="history-title">Recent Jobs</div>
            <div v-if="state.history.length" class="history-list">
              <div v-for="item in state.history" :key="item.jobId" class="history-item">
                <strong>{{ item.title }}</strong>
                <span>{{ item.createdAt }}</span>
              </div>
            </div>
            <div v-else class="history-empty">No generations yet.</div>
          </div>

          <div class="account-box">
            <template v-if="state.user">
              <strong>{{ state.user.username }}</strong>
              <span>{{ state.credits.available }} credits available</span>
              <button class="ghost small" @click="logout">Logout</button>
            </template>
            <template v-else>
              <strong>Not signed in</strong>
              <button class="ghost small" @click="state.showAuth = true">Login</button>
            </template>
          </div>
        </aside>

        <section class="studio">
          <div class="studio-main">
            <div class="studio-head">
              <div>
                <span class="eyebrow">{{ selectedFeature.subtitle }}</span>
                <h2>{{ selectedFeature.title }}</h2>
                <p>{{ selectedFeature.description }}</p>
              </div>
              <div class="studio-toolbar">
                <select v-model="state.selectedLanguage">
                  <option value="zh-CN">中文</option>
                  <option value="en">English</option>
                </select>
                <button class="ghost">Templates</button>
              </div>
            </div>

            <div class="composer">
              <label class="upload">
                <input type="file" accept=".pdf,.doc,.docx,.txt" @change="onFileChange" />
                <div>
                  <strong>Upload paper file</strong>
                  <span>{{ state.fileName || "PDF / DOC / DOCX / TXT" }}</span>
                </div>
              </label>

              <textarea
                v-model="state.prompt"
                placeholder="Describe the output you want, the tone, the audience, and any formatting preference."
              />

              <div class="composer-actions">
                <button class="ghost" @click="state.prompt = `Please create a polished ${selectedFeature.title.toLowerCase()} with clear academic structure and strong visual hierarchy.`">
                  Fill Example
                </button>
                <button class="primary" @click="generate">Generate</button>
              </div>
            </div>

            <div class="progress-panel">
              <div class="progress-head">
                <strong>Real-time progress</strong>
                <span>{{ state.currentPercent }}%</span>
              </div>
              <div class="progress-track">
                <div class="progress-bar" :style="{ width: `${state.currentPercent}%` }"></div>
              </div>
              <div class="progress-list">
                <div v-for="stage in state.currentStages" :key="stage.label" class="progress-item" :class="stage.status">
                  <span class="dot"></span>
                  <span>{{ stage.label }}</span>
                </div>
              </div>
            </div>
          </div>

          <div class="preview">
            <div class="preview-head">
              <div>
                <span class="eyebrow">Preview</span>
                <h3>Live result preview</h3>
              </div>
              <div class="preview-actions">
                <button class="ghost">Edit Text</button>
                <a class="primary export-link" :class="{ disabled: !exportHref }" :href="exportHref || undefined" target="_blank">
                  Export
                </a>
              </div>
            </div>

            <div class="preview-stage">
              <template v-if="state.generating">
                <div class="preview-loading">
                  <div class="loader-stack"></div>
                  <strong>Generating {{ selectedFeature.subtitle }}</strong>
                  <span>Preview will appear here as the render is completed.</span>
                </div>
              </template>

              <template v-else-if="state.result">
                <div class="preview-result">
                  <iframe v-if="previewHref" class="preview-frame" :src="previewHref"></iframe>
                  <template v-else>
                    <img :src="selectedFeature.image" :alt="selectedFeature.title" />
                    <div class="preview-text">
                      <strong>{{ state.result.summary }}</strong>
                      <ul>
                        <li v-for="item in state.result.outline" :key="item">{{ item }}</li>
                      </ul>
                    </div>
                  </template>
                </div>
              </template>

              <template v-else>
                <div class="preview-idle">
                  <img :src="selectedFeature.image" :alt="selectedFeature.title" />
                  <strong>{{ selectedFeature.subtitle }}</strong>
                  <span>Upload a paper or describe your request to start.</span>
                </div>
              </template>
            </div>

            <div v-if="state.result?.deliverables?.length" class="deliverables">
              <div class="deliverables-title">Exportable Files</div>
              <a
                v-for="file in state.result.deliverables"
                :key="file.name"
                class="deliverable"
                :href="file.downloadUrl ? `${apiBase}${file.downloadUrl}` : undefined"
                target="_blank"
              >
                <strong>{{ file.name }}</strong>
                <span>{{ file.format }}</span>
              </a>
            </div>
          </div>
        </section>
      </section>
    </main>

    <div v-if="state.showAuth" class="auth-modal">
      <div class="auth-card">
        <button class="close" @click="state.showAuth = false">×</button>
        <div class="tabs">
          <button :class="{ active: state.authMode === 'login' }" @click="state.authMode = 'login'">Login</button>
          <button :class="{ active: state.authMode === 'register' }" @click="state.authMode = 'register'">Register</button>
        </div>

        <form v-if="state.authMode === 'login'" class="auth-form" @submit.prevent="login">
          <input v-model="loginForm.account" placeholder="Email or username" />
          <input v-model="loginForm.password" type="password" placeholder="Password" />
          <button class="primary" type="submit">Login</button>
        </form>

        <form v-else class="auth-form" @submit.prevent="register">
          <input v-model="registerForm.email" placeholder="Email" />
          <input v-model="registerForm.username" placeholder="Username" />
          <input v-model="registerForm.password" type="password" placeholder="Password" />
          <button class="primary" type="submit">Register</button>
        </form>

        <p v-if="state.authFeedback" class="auth-feedback">{{ state.authFeedback }}</p>
      </div>
    </div>
  </div>
</template>

<style>
:root {
  color-scheme: light;
  --bg: #eef3f8;
  --surface: rgba(255, 255, 255, 0.86);
  --surface-strong: rgba(255, 255, 255, 0.96);
  --line: rgba(10, 28, 46, 0.1);
  --ink: #10233b;
  --muted: #6b7b8f;
  --navy: #102f52;
  --teal: #20b3b0;
  --shadow: 0 24px 70px rgba(8, 28, 46, 0.12);
  --radius-xl: 28px;
  --radius-lg: 22px;
  --radius-md: 18px;
  font-family: "Sora", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: var(--ink);
  background:
    radial-gradient(circle at 20% 0%, rgba(32, 179, 176, 0.16), transparent 28%),
    radial-gradient(circle at 80% 10%, rgba(16, 47, 82, 0.14), transparent 26%),
    linear-gradient(180deg, #f9fbfd 0%, var(--bg) 100%);
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-width: 320px;
}

button,
input,
textarea,
select {
  font: inherit;
}

button {
  cursor: pointer;
  border: none;
}

a {
  color: inherit;
  text-decoration: none;
}

.page {
  min-height: 100vh;
}

.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 18px 28px;
  background: rgba(248, 251, 253, 0.72);
  border-bottom: 1px solid rgba(10, 28, 46, 0.06);
  backdrop-filter: blur(16px);
}

.brand,
.top-actions,
.hero-buttons,
.composer-actions,
.preview-actions,
.studio-toolbar {
  display: flex;
  gap: 12px;
  align-items: center;
}

.brand img {
  width: 54px;
  height: 54px;
  border-radius: 16px;
  object-fit: cover;
}

.brand strong {
  display: block;
  font-size: 20px;
}

.brand span,
.history-item span,
.history-empty,
.account-box span,
.preview-loading span,
.preview-idle span,
.auth-feedback,
.tool-item span,
.preview-text ul,
.hero-copy p,
.capability-card p,
.studio-head p {
  color: var(--muted);
}

.nav {
  display: flex;
  gap: 20px;
}

.ghost,
.primary,
.tabs button,
.tool-item,
.history-item,
.deliverable,
.upload,
.export-link {
  transition:
    transform 0.18s ease,
    box-shadow 0.18s ease,
    background 0.18s ease,
    border-color 0.18s ease;
}

.ghost:hover,
.primary:hover,
.tabs button:hover,
.tool-item:hover,
.history-item:hover,
.deliverable:hover,
.upload:hover,
.export-link:hover {
  transform: translateY(-1px);
}

.ghost,
.primary,
.tabs button {
  padding: 12px 18px;
  border-radius: 999px;
}

.ghost {
  background: rgba(255, 255, 255, 0.82);
  border: 1px solid var(--line);
  color: var(--ink);
}

.ghost.small {
  padding: 10px 14px;
}

.primary {
  color: white;
  background: linear-gradient(135deg, var(--navy), var(--teal));
  box-shadow: 0 16px 32px rgba(32, 179, 176, 0.22);
}

.export-link.disabled {
  pointer-events: none;
  opacity: 0.4;
}

.hero,
.capabilities,
.workspace {
  width: min(1400px, calc(100% - 48px));
  margin: 0 auto;
}

.hero {
  padding: 42px 0 70px;
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(420px, 0.95fr);
  gap: 28px;
  align-items: center;
}

.hero-copy h1,
.section-head h2,
.studio-head h2,
.preview-head h3 {
  margin: 0;
  font-family: "Cormorant Garamond", Georgia, serif;
  letter-spacing: -0.03em;
}

.eyebrow,
.section-head span {
  display: inline-flex;
  padding: 8px 12px;
  border-radius: 999px;
  background: rgba(16, 47, 82, 0.06);
  color: var(--navy);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  font-size: 12px;
}

.hero-copy h1 {
  margin-top: 18px;
  font-size: clamp(44px, 6vw, 84px);
  line-height: 0.98;
}

.hero-copy p {
  max-width: 640px;
  margin: 20px 0 0;
  font-size: 18px;
  line-height: 1.8;
}

.hero-grid {
  column-count: 2;
  column-gap: 18px;
}

.masonry-card {
  break-inside: avoid;
  margin-bottom: 18px;
  overflow: hidden;
  border-radius: var(--radius-xl);
  background: var(--surface-strong);
  border: 1px solid var(--line);
  box-shadow: var(--shadow);
}

.masonry-card img {
  width: 100%;
  display: block;
  object-fit: cover;
}

.masonry-copy {
  padding: 16px 18px 20px;
}

.masonry-copy span {
  display: block;
  color: var(--muted);
  font-size: 13px;
  margin-bottom: 6px;
}

.masonry-copy strong {
  font-size: 26px;
}

.capabilities {
  padding: 28px 0 70px;
}

.section-head {
  margin-bottom: 26px;
}

.section-head h2 {
  margin-top: 14px;
  font-size: clamp(32px, 4vw, 54px);
}

.capability-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}

.capability-card {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  gap: 20px;
  padding: 18px;
  border-radius: var(--radius-xl);
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--shadow);
}

.capability-card img {
  width: 100%;
  height: 180px;
  object-fit: cover;
  border-radius: 18px;
}

.capability-card h3 {
  margin: 6px 0 10px;
  font-size: 28px;
}

.workspace {
  padding: 20px 0 40px;
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  gap: 18px;
}

.sidebar,
.studio,
.composer,
.progress-panel,
.auth-card {
  border-radius: var(--radius-xl);
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--shadow);
}

.sidebar {
  padding: 18px;
  display: grid;
  gap: 18px;
  align-content: start;
}

.sidebar-head strong {
  display: block;
  font-size: 18px;
}

.sidebar-head span {
  color: var(--muted);
  font-size: 13px;
}

.tool-list,
.history-list,
.deliverables {
  display: grid;
  gap: 12px;
}

.tool-item {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr);
  gap: 14px;
  padding: 12px;
  text-align: left;
  background: rgba(255, 255, 255, 0.8);
  border: 1px solid var(--line);
  border-radius: 20px;
}

.tool-item.active {
  background: linear-gradient(135deg, rgba(16, 47, 82, 0.08), rgba(32, 179, 176, 0.12));
  border-color: rgba(32, 179, 176, 0.26);
}

.tool-item img {
  width: 72px;
  height: 72px;
  object-fit: cover;
  border-radius: 16px;
}

.tool-item strong,
.history-title,
.account-box strong,
.progress-head strong,
.deliverables-title {
  display: block;
}

.history-title {
  margin-bottom: 10px;
  font-size: 14px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--muted);
}

.history-item {
  padding: 14px;
  border-radius: 18px;
  background: rgba(16, 47, 82, 0.03);
  border: 1px solid rgba(16, 47, 82, 0.08);
}

.history-item strong {
  margin-bottom: 6px;
}

.account-box {
  padding: 16px;
  border-radius: 20px;
  background: rgba(16, 47, 82, 0.04);
}

.studio {
  padding: 18px;
  display: grid;
  grid-template-columns: minmax(440px, 0.92fr) minmax(360px, 0.78fr);
  gap: 18px;
}

.studio-main,
.preview {
  display: grid;
  gap: 18px;
  align-content: start;
}

.studio-head h2 {
  margin-top: 12px;
  font-size: 46px;
}

.composer {
  padding: 18px;
}

.upload {
  display: grid;
  gap: 6px;
  padding: 16px;
  border: 1px dashed rgba(16, 47, 82, 0.16);
  border-radius: 22px;
  background: rgba(16, 47, 82, 0.03);
}

.upload input {
  display: none;
}

.composer textarea,
.studio-toolbar select,
.auth-form input {
  width: 100%;
  border-radius: 18px;
  border: 1px solid var(--line);
  padding: 14px 16px;
  background: rgba(255, 255, 255, 0.96);
  color: var(--ink);
}

.composer textarea {
  margin-top: 16px;
  min-height: 160px;
  resize: vertical;
}

.progress-panel {
  padding: 18px;
}

.progress-head {
  display: flex;
  justify-content: space-between;
  gap: 14px;
  align-items: center;
}

.progress-track {
  height: 10px;
  margin-top: 14px;
  background: rgba(16, 47, 82, 0.08);
  border-radius: 999px;
  overflow: hidden;
}

.progress-bar {
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--navy), var(--teal));
}

.progress-list {
  display: grid;
  gap: 10px;
  margin-top: 16px;
}

.progress-item {
  display: flex;
  gap: 10px;
  align-items: center;
  color: var(--muted);
}

.dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid rgba(16, 47, 82, 0.18);
}

.progress-item.done .dot {
  background: var(--teal);
  border-color: var(--teal);
}

.progress-item.active .dot {
  background: var(--navy);
  border-color: var(--navy);
}

.preview-head {
  display: flex;
  justify-content: space-between;
  gap: 14px;
  align-items: flex-start;
}

.preview-head h3 {
  margin-top: 12px;
  font-size: 38px;
}

.preview-stage {
  min-height: 520px;
  border-radius: var(--radius-xl);
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.82);
  display: grid;
  place-items: center;
  padding: 22px;
}

.preview-loading,
.preview-idle {
  text-align: center;
  display: grid;
  gap: 14px;
}

.preview-idle img,
.preview-result img {
  width: min(100%, 420px);
  border-radius: 22px;
  box-shadow: 0 20px 54px rgba(8, 28, 46, 0.14);
}

.loader-stack {
  width: 120px;
  height: 120px;
  border-radius: 30px;
  background:
    linear-gradient(135deg, rgba(16, 47, 82, 0.16), rgba(32, 179, 176, 0.22));
  position: relative;
}

.loader-stack::before,
.loader-stack::after {
  content: "";
  position: absolute;
  inset: 18px;
  border-radius: 20px;
  border: 2px solid rgba(16, 47, 82, 0.16);
}

.loader-stack::after {
  inset: 34px;
  border-color: rgba(32, 179, 176, 0.34);
}

.preview-result {
  display: grid;
  gap: 18px;
}

.preview-frame {
  width: 100%;
  min-height: 640px;
  border: 1px solid var(--line);
  border-radius: 22px;
  background: white;
}

.preview-text strong {
  display: block;
  font-size: 20px;
  margin-bottom: 12px;
}

.deliverables-title {
  font-size: 14px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--muted);
}

.deliverable {
  display: flex;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 16px;
  border-radius: 18px;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.72);
}

.auth-modal {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: grid;
  place-items: center;
  background: rgba(8, 22, 36, 0.42);
  backdrop-filter: blur(8px);
}

.auth-card {
  width: min(92vw, 480px);
  padding: 24px;
  position: relative;
}

.close {
  position: absolute;
  top: 14px;
  right: 14px;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgba(16, 47, 82, 0.06);
}

.tabs {
  display: flex;
  gap: 10px;
  margin-bottom: 20px;
}

.tabs button {
  flex: 1;
  background: rgba(16, 47, 82, 0.05);
}

.tabs button.active {
  background: linear-gradient(135deg, rgba(16, 47, 82, 0.12), rgba(32, 179, 176, 0.14));
}

.auth-form {
  display: grid;
  gap: 14px;
}

.auth-feedback {
  margin-top: 14px;
  color: #c35a48;
}

@media (max-width: 1280px) {
  .hero,
  .workspace,
  .studio,
  .capability-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 920px) {
  .topbar {
    padding: 14px;
    flex-wrap: wrap;
  }

  .nav {
    display: none;
  }

  .hero,
  .capabilities,
  .workspace {
    width: min(100%, calc(100% - 20px));
  }

  .hero {
    padding-top: 24px;
  }

  .hero-grid {
    column-count: 1;
  }

  .capability-card {
    grid-template-columns: 1fr;
  }
}
</style>
