import { useEffect, useState, lazy, Suspense } from "react";
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { getAuth, onAuthStateChanged } from "firebase/auth";
import "./App.css";
import "./styles/mobile.css";
import Header from "./components/Header";
import Footer from "./components/Footer";
import { ToastContainer, Slide, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import OwnerRoute from "./components/OwnerRoute";
import AuthPrompt from "./components/AuthPrompt";
import FloatingTimer from "./components/FloatingTimer";
import { startCloudSync, stopCloudSync, onSyncNotice } from "./Data/cloudSync";
import { startNoteHistory, stopNoteHistory } from "./Data/noteHistory";
import { setAuthState } from "./Data/authGate";
import { trackSignIn, trackVisit } from "./Data/visitTracker";
import { setTourMount } from "./components/tourControl";
import PageSkeleton from "./components/PageSkeleton";
import { StackHome, TopicNotes, DSAPrep, HLDPrep, WebBasics, Planning, Contests, AuthPage, JobTracker } from "./pageLoaders";

// Every page is its own chunk, so opening one downloads only that page — not
// the notes page's markdown renderer, the planner and the rest with it.
// (See pageLoaders: the site tour preloads them.)

// The guided tour, with the animation library it uses, loads only when
// someone starts it (tourControl.js).
const SiteTour = lazy(() => import("./components/SiteTour"));

// A page view for every route the app shows (see Data/visitTracker).
function VisitTracker() {
  const { pathname } = useLocation();
  useEffect(() => {
    trackVisit("view", pathname);
  }, [pathname]);
  return null;
}

function App() {
  const [tourWanted, setTourWanted] = useState(false);
  useEffect(() => setTourMount(() => setTourWanted(true)), []);

  // Anyone can browse; a signed-in account syncs its own progress to Firestore
  // (scoped by uid). The auth state is published first, so the store knows
  // whether a write is allowed before any page can make one.
  useEffect(() => {
    const unsub = onAuthStateChanged(getAuth(), (user) => {
      setAuthState(user ? "user" : "guest");
      trackSignIn(user);
      if (user) {
        startCloudSync(user.uid);
        startNoteHistory(user.uid);
      } else {
        stopNoteHistory();
        stopCloudSync();
      }
    });
    return unsub;
  }, []);

  // A note edited on two devices at once: say what happened to it. And warn
  // before the account's synced data outgrows its one Firestore document.
  useEffect(
    () =>
      onSyncNotice((n) => {
        if (n.type === "size") {
          toast.warn(
            `Your main progress document is at ${Math.round(n.bytes / 1024)} KB of its 1 MB limit. New note edits are saved separately; older copies still count until they are cleared.`,
            { autoClose: false }
          );
        } else if (n.type === "merged") toast.info("A note was also edited on another device. Both sets of changes were merged.");
        else toast.warn("A note changed on another device while you were editing. The newer version was kept; yours is saved in the note's History.", { autoClose: 10000 });
      }),
    []
  );

  return (
    <>
      <Router>
        <VisitTracker />
        <Header />
        {/* Placeholder cards while a page's chunk arrives, so there's no blank
            screen and the footer doesn't jump up and back down. The id is what
            the site tour animates between pages. */}
        <div id="page-root">
        <Suspense fallback={<PageSkeleton />}>
        <Routes>
          {/* The home page is the planner (a guest sees a sample day). */}
          <Route path="/" element={<Navigate to="/planning" replace />} />

          {/* The old Topics page (AI / HLD / LLD / Spring Boot) is retired:
              Core Stack replaces it. src/pages/InterviewPrep and its plan data
              are kept on disk — and their progress still cloud-syncs — but
              nothing routes or links to them, so the page is unreachable. */}
          <Route path="/interview-prep" element={<Navigate to="/core-stack" replace />} />

          {/* Open to everyone. Changing anything asks a guest to sign in. */}
          <Route path="/core-stack" element={<StackHome stackKey="corestack" />} />
          {/* Owner-only, exactly like the job tracker: a non-owner hitting this
              URL lands on Core Stack, the same place any unknown URL goes. */}
          <Route path="/ai-stack" element={<OwnerRoute aiStack />}>
            <Route path="/ai-stack" element={<StackHome stackKey="aistack" />} />
          </Route>
          {/* One full page per topic's notes. The page itself turns away a
              non-owner asking for an AI Stack topic. */}
          <Route path="/notes/:source/:topicId" element={<TopicNotes />} />
          <Route path="/dsa-prep" element={<DSAPrep />} />
          {/* Owner-only, like AI Stack. */}
          <Route path="/hld-prep" element={<OwnerRoute />}>
            <Route path="/hld-prep" element={<HLDPrep />} />
          </Route>
          {/* Owner-only, like HLD: the JS · React · Node and Python · FastAPI question banks. */}
          <Route element={<OwnerRoute />}>
            <Route path="/javascript/:mod?" element={<WebBasics techKey="javascript" />} />
            <Route path="/react/:mod?" element={<WebBasics techKey="react" />} />
            <Route path="/nodejs/:mod?" element={<WebBasics techKey="nodejs" />} />
            <Route path="/python/:mod?" element={<WebBasics techKey="python" />} />
            <Route path="/fastapi/:mod?" element={<WebBasics techKey="fastapi" />} />
          </Route>
          <Route path="/planning" element={<Planning />} />
          <Route path="/contests" element={<Contests />} />
          {/* Pipeline and Companies are for everyone; the page itself keeps
              Contacts and Openings (and their data) to the owner. */}
          <Route path="/job-tracker" element={<JobTracker />} />
          {/* Owner-only, like AI Stack: personal projects, one chapter per topic. */}
          <Route path="/projects" element={<OwnerRoute />}>
            <Route path="/projects" element={<StackHome stackKey="projects" />} />
          </Route>
          {/* Retired pages, like the old Topics page: the Interview Kit
              (src/pages/InterviewKit) and the visitors dashboard
              (src/pages/Visitors; the numbers now come as a nightly email) are
              kept on disk, but nothing routes or links to them. Their old
              addresses land on Core Stack, like any unknown URL. */}

          <Route path="/sign-in" element={<AuthPage initialMode="signin" />} />
          <Route path="/sign-up" element={<AuthPage initialMode="signup" />} />
          <Route path="/forgot-password" element={<AuthPage initialMode="reset" />} />

          <Route path="*" element={<Navigate to="/core-stack" replace />} />
        </Routes>
        </Suspense>
        </div>
        <Footer />
        <AuthPrompt />
        {/* The focus timer's small corner clock, on every page but Planning. */}
        <FloatingTimer />
        {tourWanted && (
          <Suspense fallback={null}>
            <SiteTour />
          </Suspense>
        )}
      </Router>
      {/* Only for what the screen can't show by itself (errors, sync
          conflicts, undo): a small dark pill, styled in App.css. An action
          whose result is already visible gets no toast. */}
      <ToastContainer
        position="bottom-center"
        autoClose={4000}
        hideProgressBar
        newestOnTop
        closeOnClick
        closeButton={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
        transition={Slide}
        theme="dark"
      />
    </>
  );
}

export default App;
