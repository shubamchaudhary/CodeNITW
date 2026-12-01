import { LuBoxes, LuBrainCircuit, LuBriefcase, LuCalendarDays, LuFolderKanban, LuLayers, LuTrophy } from "react-icons/lu";
import { TbBinaryTree2 } from "react-icons/tb";
import { SiJavascript, SiPython } from "react-icons/si";
import { BANK_GROUP_LABELS, WEB_BASICS, loadBank } from "../Data/WebBasics";
import { jobTabsFor } from "../pages/JobTracker/jobTabs";
import { canSeeAiStack, isOwner } from "./access";

const bankIcons = { web: SiJavascript, python: SiPython };
const chapters = (source, topics) => topics.map(({ id, title, sectionLabel }) => ({
  label: title, group: sectionLabel, id, path: `/notes/${source}/${id}`,
}));

async function bankModules(tech) {
  const modules = await loadBank(tech);
  return modules.map(module => ({ group: tech.label, label: module.title, path: `${tech.path}/${module.slug}` }));
}

const pages = [
  { path: "/core-stack", label: "Core Stack", icon: LuLayers, notes: "corestack",
    topics: async () => chapters("corestack", (await import("../Data/CoreStack")).CORE_STACK_TOPICS) },
  { path: "/dsa-prep", label: "DSA", icon: TbBinaryTree2,
    topics: async () => (await import("../Data/DSAPrep")).DSA_TOPICS.map(({ topic }) => ({
      label: topic, path: `/dsa-prep?topic=${encodeURIComponent(topic)}`,
    })) },
  { path: "/planning", label: "Planning", icon: LuCalendarDays },
  { path: "/job-tracker", label: "Jobs", icon: LuBriefcase,
    topics: async user => jobTabsFor(isOwner(user)).map(({ id, label }) => ({ label, path: `/job-tracker?tab=${id}` })) },
  { path: "/contests", label: "Contests", icon: LuTrophy },
  { path: "/hld-prep", label: "HLD", icon: LuBoxes, allowed: isOwner },
  { path: "/ai-stack", label: "AI Stack", icon: LuBrainCircuit, allowed: canSeeAiStack, notes: "aistack",
    topics: async () => chapters("aistack", (await import("../Data/AIStack")).AI_STACK_TOPICS) },
  ...Object.entries(BANK_GROUP_LABELS).map(([group, label]) => {
    const banks = WEB_BASICS.filter(tech => tech.group === group);
    return {
      path: banks[0].path, paths: banks.map(tech => tech.path), label, icon: bankIcons[group], allowed: isOwner,
      topics: async () => (await Promise.all(banks.map(bankModules))).flat(),
    };
  }),
  { path: "/projects", label: "Projects", icon: LuFolderKanban, allowed: isOwner, notes: "projects",
    topics: async () => chapters("projects", (await import("../Data/Projects")).PROJECT_TOPICS) },
];

export function libraryPagesFor(user) {
  return pages.filter(page => !page.allowed || page.allowed(user));
}

export function currentLibraryPage(items, { pathname }) {
  return items.find(page => (page.paths || [page.path]).some(path => pathname === path || pathname.startsWith(path + "/")) ||
    (page.notes && pathname.startsWith(`/notes/${page.notes}/`)));
}
