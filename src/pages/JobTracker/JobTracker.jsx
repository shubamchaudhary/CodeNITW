import React, { useState, useEffect, useMemo, useCallback, lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import PageSkeleton from "../../components/PageSkeleton";
import { getAuth, onAuthStateChanged } from "firebase/auth";
import { toast } from "react-toastify";
import { GLASS, GLASS_TRACK, SEGMENT_ON, SEGMENT_OFF } from "../../components/glass";
import PageShell from "../../components/PageShell";
import { MobileDisclosure } from "../../components/MobileNavigation";
import { KEYS, loadJSON, saveJSON, subscribe, quietly } from "../../Data/planStore";
import { requireAuth } from "../../Data/authGate";
import { whenSynced } from "../../Data/cloudSync";
import { isOwner } from "../../components/OwnerRoute";
import { COMPANIES } from "../../Data/jobTrackerCompanies";
import { roleKey } from "./jobKeys";
import { APPLIED_SET, ERASE_AFTER_DAYS, uid, linkStage, needsOutreach, customCompany, eraseCold, withLedger, withUniqueLinkIds, putBack, dayKey, todayKey, appliedTime } from "./shared";
import PipelineTab from "./PipelineTab";
import CompaniesTab from "./CompaniesTab";

// Contacts are the owner's alone: their code, the seeded HR contacts and the
// referral templates are split into chunks that are only ever requested for
// the owner account, so they never reach anyone else.
const ContactsTab = lazy(() => import("./ContactsTab"));
// Openings come from the owner's own job radar (scripts/radar), tuned to the
// owner's profile, so they are the owner's alone too.
const OpeningsTab = lazy(() => import("./OpeningsTab"));
const OWNER_TABS = new Set(["contacts", "openings"]);

// Bump this token to force a one-time clean slate for every user on next load.
// Used when the company roster is regenerated (new IDs) so stale per-company
// tracking from the old roster doesn't linger.
const PIPELINE_RESET_TOKEN = "v7-2026-07";

// Only these fields are kept, so anything retired (the old Openings tab's
// dismissed-openings map) drops out of storage with the next save.
// radarHidden is the new Openings tab's "hide" list: opening key → time hidden.
// activity is the daily-chart ledger (withLedger in shared.jsx).
function loadState() {
  const s = loadJSON(KEYS.JOB_TRACKER, {});
  // One-time reset: wipe all pipeline tracking (links/statuses) so the tracker
  // starts fresh against the v7 roster. Custom companies the user added are
  // preserved.
  if (s.pipelineReset !== PIPELINE_RESET_TOKEN) {
    // Contacts are independent of the company roster, so they survive the reset.
    return {
      companies: {},
      custom: s.custom || [],
      contacts: s.contacts || [],
      contactEdits: s.contactEdits || {},
      radarHidden: s.radarHidden || {},
      radarDismissed: s.radarDismissed || {},
      activity: s.activity || {},
      pipelineReset: PIPELINE_RESET_TOKEN,
    };
  }
  return {
    // Every job link with an id of its own (see withUniqueLinkIds).
    companies: withUniqueLinkIds(s.companies || {}),
    custom: s.custom || [],
    contacts: s.contacts || [],
    contactEdits: s.contactEdits || {},
    radarHidden: s.radarHidden || {},
    radarDismissed: s.radarDismissed || {},
    activity: s.activity || {},
    pipelineReset: s.pipelineReset,
  };
}

// The state with one job link added (see addJobs in the page). A job from the
// Naukri job finder keeps which Naukri account to apply from ("backend" | "ai").
function withJob(prev, { companyName, url, role, stage, naukriAccount }, fresh, linkId, now) {
  const name = companyName.trim();
  let company = [...COMPANIES, ...prev.custom].find((c) => c.name.toLowerCase() === name.toLowerCase());
  let custom = prev.custom;
  if (!company) {
    company = fresh;
    custom = [...custom, company];
  }
  const added = { id: linkId, label: role || "Opening", url, applied: false, addedAt: now };
  if (naukriAccount) added.naukriAccount = naukriAccount;
  if (stage === "referral") Object.assign(added, { referral: true, referralAt: now });
  if (stage === "applied") Object.assign(added, { applied: true, appliedAt: now });
  const entry = prev.companies[company.id] || {};
  const status = entry.status || "none";
  const merged = { ...entry, links: [...(entry.links || []), added] };
  if (stage === "applied" && !APPLIED_SET.has(status)) {
    merged.status = "applied";
    merged.appliedAt = entry.appliedAt || now;
  } else if (status === "none") merged.status = "toApply";
  return { ...prev, custom, companies: { ...prev.companies, [company.id]: merged } };
}

const TABS = [
  { id: "pipeline", label: "Pipeline", emoji: "📋" },
  { id: "openings", label: "Openings", emoji: "📡" },
  { id: "contacts", label: "Contacts", emoji: "📇" },
  { id: "companies", label: "Companies", emoji: "🏢" },
];

// ── Page ─────────────────────────────────────────────────────────────────────
export default function JobTracker() {
  // ?tab=openings opens a tab directly (the job finder's "Connect to your site" uses it).
  const [params, setParams] = useSearchParams();
  const activeTab = params.get("tab") || "pipeline";
  const setActiveTab = (tab) => {
    const next = new URLSearchParams(params);
    next.set("tab", tab);
    setParams(next);
  };
  const [state, setState] = useState(loadState);
  const [user, setUser] = useState(undefined); // undefined while auth loads
  const owner = isOwner(user);
  const [ownerData, setOwnerData] = useState({ templates: null, seedContacts: [] });
  // The Naukri Refresher extension's job finder in this browser, if any (finderBridge.js).
  const [finderExt, setFinderExt] = useState(null);

  useEffect(() => onAuthStateChanged(getAuth(), (u) => setUser(u || null)), []);

  // Signed in as the owner, this page connects the job finder in this browser by itself: the
  // extension gets its own token from the site, so there's nothing to copy or paste.
  useEffect(() => {
    if (!owner) {
      setFinderExt(null);
      return undefined;
    }
    let alive = true;
    import("./finderBridge")
      .then(({ connectFinder }) => connectFinder({ getIdToken: () => getAuth().currentUser?.getIdToken() }))
      .then((r) => {
        if (!alive) return;
        setFinderExt(r);
        if (r.justConnected) toast.success("Job finder connected in this browser");
        else if (r.present && r.error) toast.warn(`Job finder not connected: ${r.error}`);
      })
      .catch(() => alive && setFinderExt({ present: false }));
    return () => {
      alive = false;
    };
  }, [owner]);

  // The owner's private data, fetched only once we know it's the owner.
  useEffect(() => {
    if (!owner) {
      setOwnerData({ templates: null, seedContacts: [] });
      return undefined;
    }
    let alive = true;
    Promise.all([import("../../Data/referralTemplates"), import("../../Data/hrContacts")]).then(([t, h]) => {
      if (alive) setOwnerData({ templates: t.REFERRAL_TEMPLATES, seedContacts: h.SEED_HR_CONTACTS });
    });
    return () => {
      alive = false;
    };
  }, [owner]);

  useEffect(
    () =>
      subscribe((key) => {
        if (key === KEYS.JOB_TRACKER) setState(loadState());
      }),
    []
  );

  // Persist the one-time reset once on mount so it's written back to storage
  // (and pushed to cloud sync), not just held in memory.
  useEffect(() => {
    const raw = loadJSON(KEYS.JOB_TRACKER, {});
    if (raw.pipelineReset !== PIPELINE_RESET_TOKEN) {
      quietly(() => saveJSON(KEYS.JOB_TRACKER, {
        companies: {},
        custom: raw.custom || [],
        contacts: raw.contacts || [],
        contactEdits: raw.contactEdits || {},
        radarHidden: raw.radarHidden || {},
        radarDismissed: raw.radarDismissed || {},
        activity: raw.activity || {},
        pipelineReset: PIPELINE_RESET_TOKEN,
      }));
    }
  }, []);

  const persist = useCallback((next) => {
    setState(next);
    saveJSON(KEYS.JOB_TRACKER, next);
  }, []);

  // `change` is the fields to set, or a function from the company's entry as
  // it is when the update lands to those fields: the Pipeline's job actions
  // use that, so a sync that arrived since the page last drew isn't written
  // over with an older copy of the company's links.
  const patchCompany = useCallback(
    (id, change) => {
      if (!requireAuth("Sign in to track your applications — your pipeline is saved to your account.")) return;
      setState((prev) => {
        const existing = prev.companies[id] || {};
        const patch = typeof change === "function" ? change(existing) : change;
        const merged = { ...existing, ...patch };
        if (
          patch.status &&
          APPLIED_SET.has(patch.status) &&
          !APPLIED_SET.has(existing.status || "none") &&
          !existing.appliedAt
        ) {
          merged.appliedAt = Date.now();
        }
        if (patch.status && !APPLIED_SET.has(patch.status)) {
          delete merged.appliedAt;
        }
        const companies = { ...prev.companies, [id]: merged };
        // The ledger takes the links before and after, so one removed here
        // is still counted for the day it was acted on.
        const next = { ...prev, companies, activity: withLedger(withLedger(prev.activity, prev.companies), companies) };
        saveJSON(KEYS.JOB_TRACKER, next);
        return next;
      });
    },
    []
  );

  const addCustom = useCallback(
    (company) => {
      if (!requireAuth("Sign in to track your applications — your pipeline is saved to your account.")) return;
      persist({ ...state, custom: [...state.custom, company] });
    },
    [state, persist]
  );

  // A job link added from the Pipeline: the company is picked by name (a name
  // not in the list becomes a company of your own), and the link starts in the
  // section it was added from. One write, so the new company and its link
  // can't come apart. Returns false when a guest is asked to sign in instead.
  // addJobs does many in one write (Openings' "Add all"), skipping links
  // already in the pipeline.
  const addJobs = useCallback((items) => {
    if (!requireAuth("Sign in to track your applications — your pipeline is saved to your account.")) return false;
    // Ids and the time are made once, outside the updater, which may run twice.
    const now = Date.now();
    const prepared = items.map((it) => ({ it, fresh: customCompany({ name: it.companyName.trim() }), linkId: uid() }));
    setState((prev) => {
      const queued = new Set(Object.values(prev.companies).flatMap((e) => (e.links || []).map((l) => l.url)));
      let next = prev;
      prepared.forEach(({ it, fresh, linkId }) => {
        if (prepared.length > 1 && queued.has(it.url)) return;
        queued.add(it.url);
        next = withJob(next, it, fresh, linkId, now);
      });
      if (next !== prev) {
        next = { ...next, activity: withLedger(prev.activity, next.companies) };
        saveJSON(KEYS.JOB_TRACKER, next);
      }
      return next;
    });
    return true;
  }, []);
  const addJob = useCallback((item) => addJobs([item]), [addJobs]);

  // Undo for addJob(s) from the Openings tab: take those links back out. A
  // company left with no links goes back from "To Apply" to untracked, as in
  // Pipeline.
  const removeJobs = useCallback((items) => {
    setState((prev) => {
      let companies = prev.companies;
      items.forEach(({ companyName, url }) => {
        const name = companyName.trim().toLowerCase();
        const company = [...COMPANIES, ...prev.custom].find((c) => c.name.toLowerCase() === name);
        const entry = company && companies[company.id];
        if (!entry) return;
        const links = (entry.links || []).filter((l) => l.url !== url);
        companies = { ...companies, [company.id]: { ...entry, links, ...(!links.length && entry.status === "toApply" ? { status: "none" } : {}) } };
      });
      if (companies === prev.companies) return prev;
      const next = { ...prev, companies };
      saveJSON(KEYS.JOB_TRACKER, next);
      return next;
    });
  }, []);
  const removeJob = useCallback((item) => removeJobs([item]), [removeJobs]);

  // ── HR contacts ────────────────────────────────────────────────────────────
  // Contacts come from three places: the seeded vCard import, hrContacts saved
  // on a company card, and ones added in the Contacts tab. Only the last kind
  // lives in `contacts`; edits/removals of the other two are recorded as
  // patches in `contactEdits` keyed by the contact's synthetic id.
  const persistState = useCallback((updater) => {
    setState((prev) => {
      const next = updater(prev);
      saveJSON(KEYS.JOB_TRACKER, next);
      return next;
    });
  }, []);

  // ── Radar openings ─────────────────────────────────────────────────────────
  // The radar drops an opening within a month, so older hides are let go.
  const hideOpening = useCallback(
    (key) =>
      persistState((prev) => {
        const cut = Date.now() - 60 * 24 * 60 * 60 * 1000;
        const kept = Object.fromEntries(Object.entries(prev.radarHidden || {}).filter(([, t]) => t > cut));
        return { ...prev, radarHidden: { ...kept, [key]: Date.now() } };
      }),
    [persistState]
  );
  const unhideOpenings = useCallback(() => persistState((prev) => ({ ...prev, radarHidden: {} })), [persistState]);
  const unhideOpening = useCallback(
    (key) =>
      persistState((prev) => {
        const { [key]: _, ...rest } = prev.radarHidden || {};
        return { ...prev, radarHidden: rest };
      }),
    [persistState]
  );
  // Job links removed from the pipeline (✕): never offered in Openings again,
  // and not brought back by "Bring back skipped". Undo of the remove clears
  // it. Let go after 90 days, long after the radar has dropped the opening.
  const dismissUrls = useCallback(
    (urls, on = true) =>
      persistState((prev) => {
        const cut = Date.now() - 90 * 24 * 60 * 60 * 1000;
        const next = Object.fromEntries(Object.entries(prev.radarDismissed || {}).filter(([, t]) => t > cut));
        urls.filter(Boolean).forEach((u) => (on ? (next[u] = Date.now()) : delete next[u]));
        return { ...prev, radarDismissed: next };
      }),
    [persistState]
  );
  const dismissedUrls = useMemo(() => new Set(Object.keys(state.radarDismissed || {})), [state.radarDismissed]);
  // Every job link already in the pipeline, so an opening shows "✓ queued".
  const queuedUrls = useMemo(
    () => new Set(Object.values(state.companies).flatMap((e) => (e.links || []).map((l) => l.url))),
    [state.companies]
  );

  const addContact = useCallback(
    (data) => {
      persistState((prev) => ({ ...prev, contacts: [...prev.contacts, { id: `hc-${uid()}`, ...data }] }));
    },
    [persistState]
  );

  // Write a patch to a contact regardless of which source it came from: ones
  // added here are updated in place, seeded/company ones get an id-keyed patch.
  const patchContact = useCallback(
    (id, data) => {
      persistState((prev) =>
        prev.contacts.some((c) => c.id === id)
          ? { ...prev, contacts: prev.contacts.map((c) => (c.id === id ? { ...c, ...data } : c)) }
          : { ...prev, contactEdits: { ...prev.contactEdits, [id]: { ...prev.contactEdits[id], ...data } } }
      );
    },
    [persistState]
  );

  const editContact = useCallback(
    (id, data) => {
      patchContact(id, data);
    },
    [patchContact]
  );

  const deleteContact = useCallback(
    (c) => {
      const undo = () =>
        persistState((prev) =>
          c.source === "custom"
            ? { ...prev, contacts: [...prev.contacts, c] }
            : {
                ...prev,
                contactEdits: { ...prev.contactEdits, [c.id]: { ...prev.contactEdits[c.id], deleted: false } },
              }
        );
      persistState((prev) =>
        c.source === "custom"
          ? { ...prev, contacts: prev.contacts.filter((x) => x.id !== c.id) }
          : {
              ...prev,
              contactEdits: { ...prev.contactEdits, [c.id]: { ...prev.contactEdits[c.id], deleted: true } },
            }
      );
      toast.info(
        ({ closeToast }) => (
          <span className="text-sm">
            Removed <span className="font-semibold">{(c.name || "contact").slice(0, 30)}</span>{" "}
            <button
              onClick={() => {
                undo();
                closeToast();
              }}
              className="underline font-semibold text-accent-fg"
            >
              Undo
            </button>
          </span>
        ),
        { autoClose: 4000 }
      );
    },
    [persistState]
  );

  // Erase job links left untouched for ERASE_AFTER_DAYS (the rules are in
  // shared.jsx). Only for a signed-in account, and only once this session has
  // caught up with the cloud: erasing a stale local copy would push it over
  // edits made on another device. Says what went, with an Undo.
  useEffect(() => {
    if (!user) return undefined;
    return whenSynced(() => {
      const before = loadState().companies;
      const result = eraseCold(before);
      if (!result) return;
      persistState((prev) => {
        const r = eraseCold(prev.companies);
        return r ? { ...prev, companies: r.companies, activity: withLedger(prev.activity, prev.companies) } : prev;
      });
      const changed = Object.keys(before).filter((id) => result.companies[id] !== before[id]);
      // Undo puts the erased jobs back, and leaves anything done since as it is.
      const undo = () =>
        persistState((prev) => {
          const companies = { ...prev.companies };
          changed.forEach((id) => {
            const was = before[id].links || [];
            const kept = new Set(result.companies[id].links || []);
            const cur = companies[id] || {};
            companies[id] = {
              ...cur,
              links: putBack(cur.links || [], was, was.filter((l) => !kept.has(l))),
              ...(before[id].status === "toApply" && (cur.status || "none") === "none" ? { status: "toApply" } : {}),
            };
          });
          return { ...prev, companies };
        });
      toast.info(
        ({ closeToast }) => (
          <span className="text-sm">
            Erased {result.erased} job{result.erased === 1 ? "" : "s"} untouched for {ERASE_AFTER_DAYS}+ days{" "}
            <button
              onClick={() => {
                undo();
                closeToast();
              }}
              className="underline font-semibold"
            >
              Undo
            </button>
          </span>
        ),
        { autoClose: 8000 }
      );
    });
  }, [user, persistState]);

  // Tab badge count — mirrors the merge the Contacts tab does.
  const contactCount = useMemo(() => {
    const edits = state.contactEdits;
    let n = ownerData.seedContacts.filter((c) => !edits[c.id]?.deleted).length;
    Object.entries(state.companies).forEach(([cid, e]) =>
      (e.hrContacts || []).forEach((hc) => {
        if (!edits[`co-${cid}-${hc.id}`]?.deleted) n += 1;
      })
    );
    return n + state.contacts.filter((c) => !edits[c.id]?.deleted).length;
  }, [state.contacts, state.contactEdits, state.companies, ownerData.seedContacts]);

  const allCompanies = useMemo(() => [...COMPANIES, ...state.custom], [state.custom]);
  // Every job in the pipeline by company and title too, so its copy on another board or a
  // repost stays out of Openings (jobKeys.js).
  const takenRoles = useMemo(() => {
    const nameOf = new Map(allCompanies.map((c) => [c.id, c.name]));
    return new Set(
      Object.entries(state.companies)
        .flatMap(([id, e]) => (e.links || []).map((l) => roleKey(nameOf.get(id) || e.name, l.label)))
        .filter(Boolean)
    );
  }, [allCompanies, state.companies]);

  const entryOf = useCallback((id) => state.companies[id] || {}, [state.companies]);
  // The chart's ledger: what's stored, brought up to date with the links (not
  // written back here; every edit writes it).
  const ledger = useMemo(() => withLedger(state.activity, state.companies), [state.activity, state.companies]);

  // Job links per pipeline stage (see linkStage), plus company-level progress.
  const stats = useMemo(() => {
    const n = { toApply: 0, referral: 0, applied: 0, closed: 0, outreach: 0 };
    let inProcess = 0;
    let offers = 0;
    let appliedToday = 0;
    const today = todayKey();
    allCompanies.forEach((c) => {
      const e = state.companies[c.id] || {};
      const status = e.status || "none";
      (e.links || []).forEach((l) => {
        n[linkStage(l, e)] += 1;
        if (needsOutreach(l, e)) n.outreach += 1;
        const at = linkStage(l, e) === "applied" && appliedTime(l, e);
        if (at && dayKey(at) === today) appliedToday += 1;
      });
      if (status === "oa" || status === "interview") inProcess += 1;
      if (status === "offer") offers += 1;
    });
    return { total: allCompanies.length, ...n, appliedToday, inProcess, offers };
  }, [allCompanies, state.companies]);

  const statTiles = [
    { label: "Companies", value: stats.total, cls: "text-fg" },
    { label: "To Apply", value: stats.toApply, cls: "text-fg" },
    { label: "Referral", value: stats.referral, cls: "text-fg" },
    { label: "Outreach", value: stats.outreach, cls: "text-fg" },
    { label: "Applied today", value: stats.appliedToday, cls: "text-fg" },
    { label: "In Process", value: stats.inProcess, cls: "text-fg" },
    { label: "Offers", value: stats.offers, cls: "text-fg" },
  ];

  if (user === undefined) return <PageSkeleton />;

  // Everyone gets Pipeline and Companies (their own tracking, the shared company
  // list). Contacts exist only for the owner.
  const tabs = owner ? TABS : TABS.filter((t) => !OWNER_TABS.has(t.id));
  const currentTab = tabs.some((t) => t.id === activeTab) ? activeTab : "pipeline";

  return (
    <PageShell className="jobs-page">
      <div className="w-full max-w-[1920px] mx-auto px-4 lg:px-8 py-6">
        {/* Header */}
        <h1 className="text-[32px] leading-10 font-semibold tracking-[-0.02em] mb-6 text-fg">
          Job Application Tracker
        </h1>

        {/* Stats */}
        <MobileDisclosure label="Pipeline totals">
          <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 mb-5">
            {statTiles.map((s) => (
              <div key={s.label} className={`${GLASS} rounded-lg px-3 py-2.5 text-center`}>
                <div className={`font-mono text-[22px] leading-8 font-medium tabular-nums ${s.cls}`}>{s.value}</div>
                <div className="text-[12px] text-fg-subtle">{s.label}</div>
              </div>
            ))}
          </div>
        </MobileDisclosure>

        {/* Tab navigation */}
        <div className={`job-tabs ${GLASS_TRACK} rounded-lg p-1 mb-5 inline-flex gap-1`}>
          {tabs.map((tab) => {
            const isActive = currentTab === tab.id;
            let count = null;
            if (tab.id === "pipeline") count = stats.toApply + stats.referral + stats.applied;
            if (tab.id === "contacts") count = contactCount;
            if (tab.id === "companies") count = stats.total;
            return (
              <button
                key={tab.id}
                aria-pressed={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                  isActive
                    ? SEGMENT_ON
                    : `text-fg-muted  hover:bg-surface-hover  ${SEGMENT_OFF}`
                }`}
              >
                {tab.label}
                {count != null && (
                  <span
                    className={`ml-1.5 font-mono text-[12px] font-normal ${
                      isActive ? "text-fg-subtle" : "text-fg-subtle"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Tab content. Openings, Contacts and Companies are long lists, so they
            sit in a calm area: thin lines instead of raised cards. */}
        {currentTab === "pipeline" && (
          <PipelineTab
            allCompanies={allCompanies}
            entryOf={entryOf}
            patchCompany={patchCompany}
            addJob={addJob}
            dismissUrls={dismissUrls}
            ledger={ledger}
          />
        )}

        {currentTab === "openings" && (
          <div className="neu-calm">
          <Suspense fallback={null}>
            <OpeningsTab
              finderExt={finderExt}
              queuedUrls={queuedUrls}
              takenRoles={takenRoles}
              dismissedUrls={dismissedUrls}
              hidden={state.radarHidden}
              onHide={hideOpening}
              onUnhide={unhideOpening}
              onUnhideAll={unhideOpenings}
              addJob={addJob}
              removeJob={removeJob}
              addJobs={addJobs}
              removeJobs={removeJobs}
            />
          </Suspense>
          </div>
        )}

        {currentTab === "contacts" && (
          <div className="neu-calm">
          <Suspense fallback={null}>
          <ContactsTab
            allCompanies={allCompanies}
            companies={state.companies}
            customContacts={state.contacts}
            contactEdits={state.contactEdits}
            onAddContact={addContact}
            onEditContact={editContact}
            onPatchContact={patchContact}
            onDeleteContact={deleteContact}
          />
          </Suspense>
          </div>
        )}

        {currentTab === "companies" && (
          <div className="neu-calm">
          <CompaniesTab
            allCompanies={allCompanies}
            companies={state.companies}
            patchCompany={patchCompany}
            addCustom={addCustom}
            entryOf={entryOf}
            templates={ownerData.templates}
          />
          </div>
        )}
      </div>
    </PageShell>
  );
}
