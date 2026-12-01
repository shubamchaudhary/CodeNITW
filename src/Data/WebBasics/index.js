// Each guide has chapters (## title), reading sections (### id | title) and
// optional Python exercises (### id | title | fix/write/predict). IDs also
// identify saved notes, highlights, completion and code. Keep an ID when
// revising the same topic or exercise.

export const WEB_BASICS = [
  { key: "javascript", group: "web", path: "/javascript", label: "JavaScript", load: () => import("./javascript.md?raw") },
  { key: "react", group: "web", path: "/react", label: "React", load: () => import("./react.md?raw") },
  { key: "nodejs", group: "web", path: "/nodejs", label: "Node.js", load: () => import("./nodejs.md?raw") },
  { key: "python", group: "python", path: "/python", label: "Python", load: () => import("./python.md?raw") },
  { key: "fastapi", group: "python", path: "/fastapi", label: "FastAPI", load: () => import("./fastapi.md?raw") },
];

export const BANK_GROUP_LABELS = { web: "JS · React · Node", python: "Python · FastAPI" };

// The reader and Library share both the module URLs and the parsed bank.
const banks = new Map();
export function loadBank(tech) {
  if (!banks.has(tech.key)) {
    const bank = tech.load().then(({ default: text }) => parseStudyGuide(text).map((mod) => {
      const reading = [mod.intro, ...mod.sections.map(section => section.body)].join(" ");
      return {
        ...mod, tech,
        slug: mod.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
        readMinutes: Math.max(1, Math.ceil(reading.split(/\s+/).length / 150)),
      };
    })).catch(error => { banks.delete(tech.key); throw error; });
    banks.set(tech.key, bank);
  }
  return banks.get(tech.key);
}

// Only headings outside code fences belong to the guide's structure.
export function parseStudyGuide(text) {
  const chapters = [];
  let chapter;
  let item;
  let lines = [];
  let fence = "";

  function finishBlock() {
    const body = lines.join("\n").trim();
    if (item?.kind) item.exercise = parseExercise(body);
    else if (item) item.body = body;
    else if (chapter) chapter.intro = body;
    lines = [];
  }

  for (const line of text.replace(/\r/g, "").split("\n")) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence || marker) {
      if (!fence) fence = marker[1];
      else if (marker && marker[1].startsWith(fence) && line.trim() === marker[1]) fence = "";
      lines.push(line);
      continue;
    }

    const heading = line.match(/^## (.+)$/);
    if (heading) {
      finishBlock();
      chapter = { title: heading[1].trim(), sections: [], exercises: [] };
      chapters.push(chapter);
      item = null;
      continue;
    }

    const section = line.match(/^### ([\w-]+) \| (.+?)(?: \| (write|fix|predict))?$/);
    if (section && chapter) {
      finishBlock();
      item = { id: section[1], title: section[2].trim(), kind: section[3] };
      (item.kind ? chapter.exercises : chapter.sections).push(item);
      continue;
    }
    lines.push(line);
  }
  finishBlock();
  return chapters;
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
