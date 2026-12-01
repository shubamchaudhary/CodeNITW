const tabs = [
  { id: "pipeline", label: "Pipeline" },
  { id: "openings", label: "Openings", ownerOnly: true },
  { id: "contacts", label: "Contacts", ownerOnly: true },
  { id: "companies", label: "Companies" },
];

export function jobTabsFor(owner) {
  return tabs.filter(tab => owner || !tab.ownerOnly);
}
