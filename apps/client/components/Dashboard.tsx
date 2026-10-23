"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import SelectMenu from "@/components/SelectMenu";
import DashboardIcon from "@/components/DashboardIcon";
import { clearGoogleClientCredential, forgetAccountEmail, knownAccountEmail } from "@/lib/googleSession";
import { LANGUAGES, type EditableProfile } from "@/lib/languages";

const prompts = [
  { title: "A little taste of home", text: "What is one dish everyone should try from your hometown?", category: "FOOD & CULTURE" },
  { title: "The perfect day off", text: "If you had a whole day with no plans, how would you spend it?", category: "EVERYDAY LIFE" },
  { title: "Somewhere new", text: "Which place would you love to visit, and what would you do first?", category: "TRAVEL & DISCOVERY" },
];

const languagePresentation: Record<string, { color: string; greeting: string }> = {
  en: { color: "mint", greeting: "hello!" },
  es: { color: "peach", greeting: "¡hola!" },
  fr: { color: "lavender", greeting: "salut!" },
};

function languageName(tag: string | null) {
  return LANGUAGES.find(language => language.tag === tag)?.label ?? "N/A";
}

export default function Dashboard({ profile }: { profile: EditableProfile }) {
  const router = useRouter();
  const [language, setLanguage] = useState<string>(profile.targets[0] ?? "");
  const [range, setRange] = useState("week");
  const [promptIndex, setPromptIndex] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const displayName = profile.display_name.trim() || profile.username || "Language explorer";
  const firstName = displayName.split(/\s+/)[0];
  const initials = Array.from(displayName.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("")).join("").toUpperCase();
  const prompt = prompts[promptIndex];
  const period = range === "week" ? "This week" : "This month";
  const chartLabels = range === "week" ? ["M", "T", "W", "T", "F", "S", "S"] : ["W1", "W2", "W3", "W4"];
  const targetOptions = profile.targets.map(tag => ({
    value: tag,
    label: languageName(tag),
    detail: "Saved target language",
    code: tag.toUpperCase(),
    color: languagePresentation[tag]?.color ?? "mint",
  }));

  useEffect(() => {
    const dialog = dialogRef.current;
    if (helpOpen && !dialog?.open) dialog?.showModal();
    if (!helpOpen && dialog?.open) dialog.close();
  }, [helpOpen]);

  async function logout() {
    setLoggingOut(true);
    setLogoutError("");
    try {
      const response = await fetch("/api/session/logout", { method: "POST", credentials: "include" });
      if (!response.ok && response.status !== 401) throw new Error("Logout failed");
      await Promise.allSettled([clearGoogleClientCredential(knownAccountEmail())]);
      forgetAccountEmail();
      router.replace("/");
    } catch {
      setLogoutError("We couldn’t sign you out. Please try again.");
      setLoggingOut(false);
    }
  }

  return (
    <div className="holathere-dashboard app-shell">
      <aside className="sidebar">
        <Link className="brand" href="/dashboard" aria-label="HolaThere dashboard">
          <span className="brand-mark">h<span>“</span></span>
          <span>hola<span className="brand-there">there</span><span className="brand-dot">.</span></span>
        </Link>
        <div className="workspace-label">YOUR SPACE</div>
        <nav aria-label="Main navigation">
          <a className="nav-item active" href="#overview" aria-current="page" aria-label="Overview"><DashboardIcon name="grid" />Overview<span className="nav-active-dot" /></a>
          <a className="nav-item" href="#history" aria-label="Conversations"><DashboardIcon name="clock" />Conversations</a>
          <a className="nav-item" href="#language-stats" aria-label="Language stats"><DashboardIcon name="language" />Language stats</a>
        </nav>
        <div className="sidebar-note">
          <div className="note-art" aria-hidden="true"><span>hola!</span><span>hello.</span></div>
          <h3>A little conversation.<br />A whole new connection.</h3>
          <p>Make room for another point of view.</p>
        </div>
        <div className="sidebar-bottom"><span className="sidebar-caption">A space for real conversations.</span></div>
      </aside>

      <div className="page-shell" id="overview">
        <header className="topbar">
          <span className="breadcrumb">Your space <span>/</span> <strong>Overview</strong></span>
          <div className="topbar-right">
            <button className="icon-button help-button" aria-label="Dashboard help" onClick={() => setHelpOpen(true)}><DashboardIcon name="help" /></button>
            <span className="topbar-divider" />
            <Link href="/profile" className="profile-button" aria-label="Edit profile">
              <span className="avatar profile-avatar" aria-hidden="true">{initials}</span>
              <span className="account-name"><span>{displayName}</span><small>Edit profile</small></span>
              <span className="mobile-edit-label">Edit profile</span>
              <DashboardIcon name="chevron" size={16} />
            </Link>
            <button className="logout-button" onClick={logout} disabled={loggingOut}>{loggingOut ? "Signing out…" : "Log out"}</button>
          </div>
        </header>

        <main>
          <div className="page-intro">
            <div>
              <div className="eyebrow">A GOOD DAY TO CONNECT</div>
              <h1>More than words. <span>Real connections.</span></h1>
              <p>Welcome back, {firstName}. Your next conversation starts here.</p>
            </div>
            <span className="date-label"><DashboardIcon name="globe" size={16} />Your world, a little closer</span>
          </div>
          {logoutError && <p className="dashboard-error" role="alert">{logoutError}</p>}

          <div className="dashboard-grid">
            <section className="practice-card" aria-labelledby="practice-title">
              <div className="practice-topline">
                <span className="section-kicker"><span className="tiny-spark">✦</span> YOUR NEXT CONVERSATION</span>
                <span className="one-to-one"><DashboardIcon name="video" size={14} />1-to-1 practice</span>
              </div>
              <div className="conversation-art" aria-hidden="true">
                <div className="orbit orbit-one" /><div className="orbit orbit-two" />
                <span className="art-dot dot-one" /><span className="art-dot dot-two" /><span className="art-spark">✧</span>
                <div className="speech speech-front">hello.<span className="speech-smile">⌣</span></div>
                <div className="speech speech-back">{languagePresentation[language]?.greeting ?? "hola!"}</div><span className="art-plus">+</span>
              </div>
              <div className="practice-content">
                <h2 id="practice-title">A conversation can change your day.</h2>
                <p>Meet someone who speaks your language.<br />And help them discover yours.</p>
              </div>
              <div className="queue-form">
                <label id="target-language-label" htmlFor="target-language">I want to practice</label>
                <div className="queue-controls">
                  <SelectMenu id="target-language" labelId="target-language-label" value={language} onChange={setLanguage} options={targetOptions} placeholder="N/A — add a target language" />
                  <button className="join-button" disabled aria-describedby="partner-availability"><DashboardIcon name="video" />Find a partner<DashboardIcon name="arrow" size={18} /></button>
                </div>
                <div className="queue-footnote">
                  {profile.native_language ? <span>Your {languageName(profile.native_language)} can help someone, too.</span> : <Link href="/profile">Add your native language in your profile.</Link>}
                </div>
                <p className="availability-note" id="partner-availability"><span className="availability-badge">Coming soon</span>Partner matching isn’t available yet.</p>
                {!profile.targets.length && <p className="target-hint"><Link href="/profile">Choose a target language in your profile <DashboardIcon name="arrow" size={13} /></Link></p>}
              </div>
              <div className="practice-bottom"><DashboardIcon name="shield" size={15} /><span>One person. An open mind. A shared conversation.</span></div>
            </section>

            <section className="activity-card card" aria-labelledby="activity-title">
              <div className="card-heading">
                <h2 id="activity-title">Your time, well spoken.</h2>
                <SelectMenu id="activity-period" label="Activity period" value={range} onChange={setRange} compact options={[{ value: "week", label: "This week" }, { value: "month", label: "This month" }]} />
              </div>
              <div className="activity-stat"><strong className="unavailable-number">N/A</strong><span className="stat-caption">of real conversation</span></div>
              <div className="chart chart-unavailable" role="img" aria-label={`${period}: speaking activity is not available`}>
                {chartLabels.map((label, index) => <div className="chart-column" key={`${range}-${index}`}><div className="chart-track"><div className="chart-placeholder" /></div><span>{label}</span></div>)}
                <span className="chart-empty-label">Activity not available</span>
              </div>
              <div className="activity-bottom"><span><strong>N/A</strong> conversations</span><span><strong>N/A</strong> people met</span></div>
              <span className="sample-caption">Your practice activity will appear here.</span>
            </section>

            <section className="history-card card" id="history" aria-labelledby="history-title">
              <div className="card-heading"><div><h2 id="history-title">Recent conversations</h2><p>Your latest language exchanges.</p></div><span className="period-label">N/A</span></div>
              <div className="history-empty">
                <div className="empty-conversation-art" aria-hidden="true"><span /><span /><span /></div>
                <h3>Room for a new connection.</h3>
                <p>Conversation history isn’t available yet.</p>
                <div className="history-placeholder" aria-label="Conversation details are not available">
                  <span className="empty-avatar"><DashboardIcon name="headphones" size={20} /></span>
                  <span><strong>N/A</strong><small>Partner &amp; language</small></span>
                  <span className="empty-duration">N/A <small>Duration</small></span>
                </div>
              </div>
              <div className="history-footer"><span className="sample-caption">Your conversations, all in one place.</span><span><DashboardIcon name="headphones" size={14} />A little practice, a real connection.</span></div>
            </section>

            <section className="language-time-card card" id="language-stats" aria-labelledby="language-time-title">
              <div className="card-heading"><h2 id="language-time-title">Time by language</h2><span className="period-label">{period}</span></div>
              <p className="language-time-intro">Your speaking time, language by language.</p>
              <ul className="language-time-list" aria-label="Speaking time by language">
                {(targetOptions.length ? targetOptions : [{ value: "unavailable", label: "N/A", code: "—", color: "mint" }]).map(item => (
                  <li className={`language-time-row ${item.color}`} key={item.value}>
                    <div className="language-time-heading"><span className="language-time-name"><span className={`language-symbol ${item.color}`}>{item.code}</span><strong>{item.label}</strong></span><strong className="language-time-value unavailable-number">N/A</strong></div>
                    <div className="language-time-track" aria-hidden="true" />
                    <div className="language-time-meta"><span>Conversations · N/A</span><span>Speaking time · N/A</span></div>
                  </li>
                ))}
              </ul>
              <p className="sample-caption">Speaking time isn’t available yet.</p>
            </section>

            <section className="prompt-card" aria-labelledby="prompt-title">
              <div className="prompt-top"><span><DashboardIcon name="spark" size={16} />A LITTLE ICEBREAKER</span><span>0{promptIndex + 1} / 03</span></div>
              <span className="prompt-category">{prompt.category}</span>
              <h2 id="prompt-title">{prompt.title}</h2><p>{prompt.text}</p>
              <button className="text-button" onClick={() => setPromptIndex((promptIndex + 1) % prompts.length)}>Another idea<DashboardIcon name="arrow" size={16} /></button>
              <div className="prompt-decoration" aria-hidden="true">“</div>
            </section>
          </div>
          <footer className="page-footer"><span>Made for the conversations that bring us closer.</span><span>HolaThere · Your space</span></footer>
        </main>
      </div>

      <dialog ref={dialogRef} className="detail-dialog" onCancel={() => setHelpOpen(false)} onClick={event => { if (event.target === event.currentTarget) setHelpOpen(false); }}>
        <button className="dialog-close icon-button" aria-label="Close help" onClick={() => setHelpOpen(false)}><DashboardIcon name="close" /></button>
        <span className="dialog-icon"><DashboardIcon name="help" size={27} /></span>
        <span className="eyebrow">YOUR SPACE</span><h2>A little help getting started.</h2>
        <p>Use Edit profile to update the languages you speak and want to practice. Your saved target languages appear in the practice selector.</p>
        <p className="dialog-muted">Partner matching is coming soon. Speaking time and conversation history show N/A until they’re available.</p>
        <button className="join-button dialog-action" onClick={() => setHelpOpen(false)}>Got it<DashboardIcon name="check" size={17} /></button>
      </dialog>
    </div>
  );
}
