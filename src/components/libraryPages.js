import { LuBoxes, LuBrainCircuit, LuBriefcase, LuCalendarDays, LuContact, LuFolderKanban, LuLayers, LuRadar, LuTrophy } from "react-icons/lu";
import { TbBinaryTree2 } from "react-icons/tb";
import { SiFastapi, SiJavascript, SiNodedotjs, SiPython, SiReact } from "react-icons/si";
import { WEB_BASICS, loadBank } from "../Data/WebBasics";
import { canSeeAiStack, isOwner } from "./access";

const bankIcons = { javascript: SiJavascript, react: SiReact, nodejs: SiNodedotjs, python: SiPython, fastapi: SiFastapi };
const chapters = (source, topics) => topics.map(({ id, title, sectionLabel }) => ({
  label: title, group: sectionLabel, id, path: `/notes/${source}/${id}`,
}));

const pages = [
  { path: "/core-stack", label: "Core Stack", icon: LuLayers, notes: "corestack",
    topics: async () => chapters("corestack", (await import("../Data/CoreStack")).CORE_STACK_TOPICS) },
  { path: "/dsa-prep", label: "DSA", icon: TbBinaryTree2,
    topics: async () => (await import("../Data/DSAPrep")).DSA_TOPICS.map(({ topic }) => ({
      label: topic, path: `/dsa-prep?topic=${encodeURIComponent(topic)}`,
    })) },
  { path: "/planning", label: "Planning", icon: LuCalendarDays },
  { path: "/job-tracker", label: "Jobs", icon: LuBriefcase,
    topics: async () => ["Pipeline", "Companies"].map(label => ({ label, path: `/job-tracker?tab=${label.toLowerCase()}` })) },
  { path: "/contests", label: "Contests", icon: LuTrophy },
  { path: "/hld-prep", label: "HLD", icon: LuBoxes, allowed: isOwner },
  { path: "/ai-stack", label: "AI Stack", icon: LuBrainCircuit, allowed: canSeeAiStack, notes: "aistack",
    topics: async () => chapters("aistack", (await import("../Data/AIStack")).AI_STACK_TOPICS) },
  ...WEB_BASICS.map(tech => ({
    path: tech.path, label: tech.label, icon: bankIcons[tech.key], allowed: isOwner,
    topics: async () => (await loadBank(tech)).map(m => ({ label: m.title, path: `${tech.path}/${m.slug}` })),
  })),
  { path: "/projects", label: "Projects", icon: LuFolderKanban, allowed: isOwner, notes: "projects",
    topics: async () => chapters("projects", (await import("../Data/Projects")).PROJECT_TOPICS) },
  { path: "/job-tracker?tab=openings", label: "Openings", icon: LuRadar, allowed: isOwner },
  { path: "/job-tracker?tab=contacts", label: "Contacts", icon: LuContact, allowed: isOwner },
];

export function libraryPagesFor(user) {
  return pages.filter(page => !page.allowed || page.allowed(user));
}

export function currentLibraryPage(items, { pathname, search }) {
  const tab = new URLSearchParams(search).get("tab");
  return items.find(p => p.path === pathname + "?tab=" + tab)
    || items.find(p => p.path === pathname || pathname.startsWith(p.path + "/") ||
      (p.notes && pathname.startsWith(`/notes/${p.notes}/`)));
}
