import React, { useEffect, useState } from "react";
import { FiChevronDown, FiSliders } from "react-icons/fi";
import { toast } from "react-toastify";
import { readingList } from "./stacks";
import { hasLecture, lectureMinutes } from "./lectures";
import { DoneCircle } from "./StackNav";
import { LectureCard } from "./LectureCard";
import InterviewPromptCard from "./InterviewPromptCard";
import { hasInterviewPrompt } from "../../Data/aiStackInterview";
import { Button, PriorityTag, Icon, buttonClass } from "../../components/ui";
import { KEYS, subscribe, revisionState, revisedDaysAgo, setRevised, REVISE_DAYS } from "../../Data/planStore";

// Where a finished topic stands on revision (Data/planStore), kept current.
function useRevision(source, id, done) {
  const read = () => (done ? { state: revisionState(source, id), days: revisedDaysAgo(source, id) } : { state: null, days: null });
  const [rev, setRev] = useState(read);
  useEffect(() => {
    setRev(read());
    return subscribe((key) => {
      if (key === KEYS.REVISED || key.endsWith("Timestamps")) setRev(read());
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, id, done]);
  return rev;
}


// The top of a topic page, laid out like an article: where it sits, its title,
// why it matters, the two things you do with a topic (finish it, plan it), and
// then what to watch before reading the notes. The questions that used to sit
// on the topic card live in the notes themselves now.
export default function TopicLead({ stack, owner, topic, done, doneDays, planned, onToggleDone, onTogglePlanned, meta, tools, mobile }) {
  const items = readingList(stack, topic);
  const tag = stack.tag(topic);
  const summary = stack.summary(topic);
  // Finished on an earlier day: revise it every REVISE_DAYS.
  const revision = useRevision(stack.key, topic.id, done);

  return (
    <header className="topic-lead mb-10">
      <p className="flex items-center gap-2 text-[14px] font-medium text-fg-subtle">
        {stack.eyebrow(topic)}
        {tag && <PriorityTag tag={tag} />}
      </p>
      <h1 data-reader-heading="Overview" className="mt-1.5 text-[26px] leading-8 sm:text-[32px] sm:leading-10 font-semibold tracking-[-0.02em] text-fg">
        {topic.title}
      </h1>
      {summary && <p className="mt-3 max-w-[46rem] text-[16px] leading-[26px] text-fg-muted">{summary}</p>}

      <div className="topic-actions mt-5 flex flex-wrap items-center gap-2">
        <Button
          variant={done ? "ghost-success" : "ghost"}
          data-tour="mark-done"
          onClick={onToggleDone}
          title={done ? "Done — click to mark as not done" : "Mark this topic as done"}
          className="pl-2.5"
        >
          <DoneCircle done={done} />
          {done ? (doneDays != null ? `Done · ${doneDays === 0 ? "today" : `${doneDays}d ago`}` : "Done") : "Mark as done"}
        </Button>
        {(revision.state === "revise" || revision.state === "revised") && (
          <Button
            variant={revision.state === "revised" ? "ghost-success" : "ghost-brand"}
            onClick={() => setRevised(stack.key, topic.id, revision.state === "revise")}
            title={
              revision.state === "revised"
                ? `Counts as revised for ${REVISE_DAYS} days — click to take it back`
                : `Not revised in the last ${REVISE_DAYS} days — click when you have`
            }
            className="pl-2.5"
          >
            <DoneCircle done={revision.state === "revised"} />
            {revision.state === "revised"
              ? `Revised · ${revision.days === 0 ? "today" : `${revision.days}d ago`}`
              : "Mark revised"}
          </Button>
        )}
        <Button
          variant={planned ? "ghost-brand" : "ghost"}
          data-tour="add-today"
          onClick={onTogglePlanned}
          title={planned ? "On today's plan — click to remove" : "Add this topic to today's plan"}
          className="pl-2.5"
        >
          {planned ? <Icon.check /> : <Icon.plus />}
          {planned ? "On today's plan" : "Add to today"}
        </Button>
        {meta && <span className="ml-1 text-[13px] text-fg-subtle">{meta}</span>}
        {tools && (mobile ? (
          <details key={topic.id} className="mobile-reading-tools">
            <summary><FiSliders aria-hidden="true" />Reading tools<FiChevronDown aria-hidden="true" /></summary>
            <div className="flex flex-wrap items-center gap-2">{tools}</div>
          </details>
        ) : <div className="ml-auto flex flex-wrap items-center gap-2">{tools}</div>)}
      </div>

      <div className="mt-6 border-t border-line" />

      {hasInterviewPrompt(stack.key, topic.id) && <InterviewPromptCard key={topic.id} id={topic.id} owner={owner} />}
      {hasLecture(stack.key, topic.id, owner) && <LectureCard key={topic.id} id={topic.id} minutes={lectureMinutes(stack.key, topic.id)} />}
      {items.length > 0 && <WatchFirst key={topic.id} items={items} mobile={mobile} />}
    </header>
  );
}

function fmtMinutes(total) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// What to watch (or read) before the notes: one panel, one row per resource.
// Each opens where it lives — the playlist for a playlist video, the page for
// a doc — with its title one click from the clipboard for searching.
function WatchFirst({ items, mobile }) {
  const [expanded, setExpanded] = useState(false);
  const videos = items.filter((i) => i.kind === "video").length;
  const minutes = items.reduce((n, i) => n + (i.minutes || 0), 0);
  const approx = items.some((i) => i.estimate || (!i.minutes && i.kind !== "self"));
  const allVideos = videos === items.length;
  const heading = allVideos ? (videos === 1 ? "Watch the video" : `Watch the ${videos} videos`) : "Watch & read first";
  const HeadIcon = allVideos ? Icon.play : Icon.doc;

  const Heading = mobile ? "button" : "div";
  return (
    <section data-reader-heading={heading} className="topic-resources mt-6 rounded-lg border border-line bg-canvas overflow-hidden">
      <Heading {...(mobile ? { type: "button", "aria-expanded": expanded, onClick: () => setExpanded(!expanded) } : {})}
        className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 bg-surface-subtle border-b border-line">
        <span className="text-fg-subtle">
          <HeadIcon />
        </span>
        <span className="text-[15px] leading-[22px] font-semibold text-fg">{heading}</span>
        <span className="font-mono text-[12px] tabular-nums text-fg-subtle">
          {items.length} {items.length === 1 ? "resource" : "resources"}
          {minutes > 0 && ` · ${approx ? "≈" : ""}${fmtMinutes(minutes)}`}
        </span>
        {mobile ? <FiChevronDown aria-hidden="true" /> : <span className="ml-auto text-[12px] text-fg-subtle hidden sm:block">Before you read the notes</span>}
      </Heading>

      {(!mobile || expanded) && <ol className="divide-y divide-line">
        {items.map((r, i) => (
          <WatchItem key={r.id || i} r={r} n={i + 1} />
        ))}
      </ol>}
    </section>
  );
}

function WatchItem({ r, n }) {
  const href = r.url || r.playlistUrl;
  const isPlaylist = r.kind === "video" && !r.url && r.playlistUrl;
  const label = r.kind === "doc" ? "Read" : r.kind === "course" ? "Open course" : isPlaylist ? "Open playlist" : "Watch";
  const mono = (s) => <span className="font-mono tabular-nums">{s}</span>;
  const where = [
    r.source,
    isPlaylist && r.position ? <>{mono(`#${r.position}`)} in playlist</> : null,
    r.minutes ? mono(`${r.estimate ? "≈" : ""}${fmtMinutes(r.minutes)}`) : null,
  ].filter(Boolean);

  return (
    <li className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3">
      <span className="hidden sm:block w-5 font-mono text-[12px] font-medium tabular-nums text-fg-subtle shrink-0">
        {String(n).padStart(2, "0")}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[14px] leading-5 font-medium text-fg">{r.title}</p>
        {(where.length > 0 || r.kind === "self") && (
          <p className="mt-0.5 text-[12px] leading-4 text-fg-subtle">
            {r.kind === "self"
              ? r.source || "Your own codebase"
              : where.map((w, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && " · "}
                    {w}
                  </React.Fragment>
                ))}
          </p>
        )}
        {r.note && <p className="mt-1 text-[12px] leading-relaxed text-warning-fg">{r.note}</p>}
      </div>
      {r.kind !== "self" && (
        <div className="flex items-center gap-1 shrink-0">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              navigator.clipboard?.writeText(r.title);
              toast.success("Title copied");
            }}
            title="Copy the title to search for it"
            aria-label="Copy title"
          >
            <Icon.copy />
          </Button>
          {href && (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              title={isPlaylist ? `Video #${r.position} in this playlist` : href}
              className={buttonClass("secondary", "sm")}
            >
              <Icon.external className="w-3.5 h-3.5" />
              {label}
            </a>
          )}
        </div>
      )}
    </li>
  );
}
