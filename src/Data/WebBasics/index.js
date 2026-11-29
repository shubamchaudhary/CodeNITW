// The owner-only question banks: JS · React · Node, and Python · FastAPI.
// One markdown file per tech, so answers can carry tables and code. Each file
// is a list of modules ("## Title") in learning order, each with an optional
// theory section (whatever sits between the heading and its first question:
// the idea the module hangs on, shown above the questions) and a list of
// questions ("### id | Question", optionally "| asked=N" for how many real
// interview write-ups asked it) whose body is the answer. The ids are what
// the ticks are stored under, so never renumber them — add new ones at the end.
//
// A coding exercise sits between the questions it practises:
// "### pe01 | Title | write" (or "| fix", "| predict"). Its body is the task in
// markdown, then fenced blocks tagged after the language — ```python starter
// (what the editor opens with), ```python tests (the checks, see
// pages/WebBasics/python/harness.py), ```python solution, or ```python predict
// (code whose output you guess) — and optional "#### Hint" and "#### Why"
// sections (shown on request, and with the solution).

export const WEB_BASICS = [
  { key: "javascript", group: "web", path: "/javascript", label: "JavaScript", load: () => import("./javascript.md?raw") },
  { key: "react", group: "web", path: "/react", label: "React", load: () => import("./react.md?raw") },
  { key: "nodejs", group: "web", path: "/nodejs", label: "Node.js", load: () => import("./nodejs.md?raw") },
  { key: "python", group: "python", path: "/python", label: "Python", load: () => import("./python.md?raw") },
  { key: "fastapi", group: "python", path: "/fastapi", label: "FastAPI", load: () => import("./fastapi.md?raw") },
];

export const WEB_BASICS_PATHS = WEB_BASICS.filter((t) => t.group === "web").map((t) => t.path);
export const PYTHON_BASICS_PATHS = WEB_BASICS.filter((t) => t.group === "python").map((t) => t.path);

// The reader and Library share both the module URLs and the parsed bank.
const banks = new Map();
export function loadBank(tech) {
  if (!banks.has(tech.key)) {
    const bank = tech.load().then(({ default: text }) => parseQuestionBank(text).map((mod, i) => ({
      ...mod, index: i + 1, slug: mod.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), tech,
    }))).catch(error => { banks.delete(tech.key); throw error; });
    banks.set(tech.key, bank);
  }
  return banks.get(tech.key);
}

// What the evidence behind the "asked" counts is, per group (null: none).
// (scripts/data/pythonInterviewEvidence.md says how the Python counts were made.)
export const ASKED_SOURCE = {
  web: null,
  python:
    "“asked N×”: how many of 456 LeetCode Discuss interview write-ups (Oct 2024 – Oct 2026) that mention Python asked it. Question banks excluded; read it as an ordering, not a percentage.",
};

// First read plus trying the answer out loud: 2.5 minutes a question, and
// another minute for every hundred words of answer and code.
function minutesFor(answer) {
  const words = answer.split(/\s+/).filter(Boolean).length;
  return Math.max(2, Math.round(2.5 + words / 100));
}

// Headings inside fenced code are code (a "## " line in a bash snippet), so
// only lines outside a fence can open a module or a question.
export function parseQuestionBank(text) {
  const modules = [];
  let mod = null;
  let q = null;
  let fence = null;
  const theoryOf = (m) => {
    m.theory = m.theoryLines.join("\n").trim();
    delete m.theoryLines;
  };
  const flush = () => {
    if (q) {
      q.answer = q.lines.join("\n").trim();
      q.minutes = minutesFor(q.answer);
      if (q.kind) q.exercise = parseExercise(q.answer);
      delete q.lines;
      q = null;
    }
  };

  for (const line of text.replace(/\r/g, "").split("\n")) {
    const f = line.match(/^\s*(`{3,}|~{3,})/);
    const into = q ? q.lines : mod?.theoryLines;
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && line.trim() === f[1]) fence = null;
      into?.push(line);
      continue;
    }
    if (f) {
      fence = f[1];
      into?.push(line);
      continue;
    }
    const m = line.match(/^## (.+)$/);
    if (m) {
      flush();
      if (mod?.theoryLines) theoryOf(mod);
      mod = { title: m[1].trim(), theoryLines: [], questions: [] };
      modules.push(mod);
      continue;
    }
    const h = line.match(/^### ([\w-]+) \| (.+?)(?: \| asked=(\d+))?(?: \| (write|fix|predict))?$/);
    if (h && mod) {
      flush();
      if (mod.theoryLines) theoryOf(mod);
      q = { id: h[1], question: h[2].trim(), asked: h[3] ? Number(h[3]) : null, kind: h[4] || null, lines: [] };
      mod.questions.push(q);
      continue;
    }
    into?.push(line);
  }
  flush();
  if (mod?.theoryLines) theoryOf(mod);

  // Questions and exercises are counted apart: Q1, Q2… and E1, E2…
  let n = 0;
  let e = 0;
  modules.forEach((md) => md.questions.forEach((x) => (x.number = x.kind ? ++e : ++n)));
  return modules;
}

const PART = /^(`{3,})(\w+) (starter|tests|solution|predict)\s*$/;

// An exercise body → { prompt, starter, tests, solution, predict, hint, why }.
export function parseExercise(body) {
  const ex = { prompt: [], starter: "", tests: "", solution: "", predict: "", hint: "", why: "" };
  let into = ex.prompt; // where plain lines go: the prompt, or a #### section
  const lines = body.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const part = lines[i].match(PART);
    if (part) {
      const code = [];
      while (++i < lines.length && lines[i].trim() !== part[1]) code.push(lines[i]);
      ex[part[3]] = code.join("\n");
      continue;
    }
    const section = lines[i].match(/^#### (Hint|Why)\s*$/);
    if (section) {
      ex[section[1].toLowerCase()] = into = [];
      continue;
    }
    into.push(lines[i]);
  }
  for (const k of ["prompt", "hint", "why"]) ex[k] = Array.isArray(ex[k]) ? ex[k].join("\n").trim() : ex[k];
  return ex;
}
