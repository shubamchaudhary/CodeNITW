import React, { useEffect, useId, useRef, useState } from "react";
import { FiLogIn, FiLogOut, FiUser } from "react-icons/fi";
import { requestSignIn } from "../Data/authGate";

export default function PanelAccount({ user, onLogout }) {
  const [showProfile, setShowProfile] = useState(false);
  const profile = useRef(null);
  const trigger = useRef(null);
  const id = useId();

  useEffect(() => {
    if (!showProfile) return;
    const dismiss = event => {
      if (!profile.current?.contains(event.target)) setShowProfile(false);
    };
    const onEscape = event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setShowProfile(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", onEscape, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", onEscape, true);
    };
  }, [showProfile]);

  if (user === undefined) return null;
  return (
    <div className="panel-account">
      {user && <div className="panel-profile" ref={profile}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setShowProfile(false); }}>
        <button className="panel-action" type="button" ref={trigger} aria-label="Profile" title="Profile"
          aria-expanded={showProfile} aria-controls={showProfile ? id : undefined} onClick={() => setShowProfile(value => !value)}>
          <FiUser aria-hidden="true" /><span className="panel-caption">Profile</span>
        </button>
        {showProfile && <div className="panel-profile-info" id={id} role="status">
          <span>Signed in as</span><strong>{user.email}</strong>
        </div>}
      </div>}
      {user ? <button className="panel-action" type="button" aria-label="Sign out" title="Sign out" onClick={onLogout}>
        <FiLogOut aria-hidden="true" /><span className="panel-caption">Sign out</span>
      </button> : <button className="panel-action" type="button" aria-label="Sign in" title="Sign in" onClick={() => requestSignIn()}>
        <FiLogIn aria-hidden="true" /><span className="panel-caption">Sign in</span>
      </button>}
    </div>
  );
}
