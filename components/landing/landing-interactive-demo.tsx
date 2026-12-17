"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Clock,
  Globe,
  LayoutDashboard,
  MessageSquare,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  Smartphone,
  Users,
  Wallet,
} from "lucide-react";
import {
  DEMO_BRANCHES,
  DEMO_TABS,
  INITIAL_DEMO_MEMBERS,
  formatMoneyINR,
  getInitials,
  type DemoMember,
  type DemoTab,
  type MessageLanguage,
  type ProfileSubTab,
} from "@/lib/landing/landing-data";
import {
  DemoStatusPill,
  LandingChart,
  LandingMiniBars,
} from "@/components/landing/landing-charts";
import { useLandingChrome } from "@/components/landing/landing-chrome";

function AnimatedNumber({
  value,
  formatter,
  animate,
}: {
  value: number;
  formatter?: (n: number) => string;
  animate: boolean;
}) {
  const [displayValue, setDisplayValue] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    if (!animate) {
      currentRef.current = value;
      return;
    }

    const start = currentRef.current;
    if (start === value) return;

    let frameId = 0;
    const duration = 260;
    const t0 = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(start + (value - start) * eased);
      currentRef.current = next;
      setDisplayValue(next);
      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      }
    };

    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [value, animate]);

  const effective = animate ? displayValue : value;
  return <>{formatter ? formatter(effective) : effective}</>;
}

const TAB_ICON_MAP: Record<DemoTab, React.ReactNode> = {
  Dashboard: <LayoutDashboard size={17} aria-hidden="true" />,
  Members: <Users size={17} aria-hidden="true" />,
  "Follow-ups": <MessageSquare size={17} aria-hidden="true" />,
  Attendance: <ScanLine size={17} aria-hidden="true" />,
};

export function LandingInteractiveDemo() {
  const { prefersReduced, showToast } = useLandingChrome();

  const [tab, setTab] = useState<DemoTab>("Dashboard");
  const [members, setMembers] = useState<DemoMember[]>(() =>
    INITIAL_DEMO_MEMBERS.map((m) => ({ ...m }))
  );
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [profileTab, setProfileTab] = useState<ProfileSubTab>("Overview");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [branch, setBranch] = useState<string>("All branches");
  const [language, setLanguage] = useState<MessageLanguage>("English");
  const [messageMemberId, setMessageMemberId] = useState<number>(1);

  useEffect(() => {
    const handleJump = (e: Event) => {
      const evt = e as CustomEvent<DemoTab>;
      if (evt.detail && DEMO_TABS.includes(evt.detail)) {
        setTab(evt.detail);
        setSelectedId(null);
        setQuery("");
        setStatusFilter("All");
        setProfileTab("Overview");
      }
    };
    window.addEventListener("gymapra-demo-tab", handleJump);
    return () => window.removeEventListener("gymapra-demo-tab", handleJump);
  }, []);

  const chooseTab = (nextTab: DemoTab) => {
    setTab(nextTab);
    setSelectedId(null);
    setQuery("");
    setStatusFilter("All");
    setProfileTab("Overview");
  };

  const resetDemo = () => {
    setMembers(INITIAL_DEMO_MEMBERS.map((m) => ({ ...m })));
    setTab("Dashboard");
    setSelectedId(null);
    setQuery("");
    setStatusFilter("All");
    setBranch("All branches");
    setLanguage("English");
    setMessageMemberId(1);
    setProfileTab("Overview");
    showToast("Sample demo reset");
  };

  const checkInMember = (memberId: number) => {
    setMembers((prev) =>
      prev.map((m) =>
        m.id === memberId && !m.present && m.status !== "Expired"
          ? { ...m, present: true, visits: m.visits + 1 }
          : m
      )
    );
    showToast("Sample attendance updated");
  };

  const markFollowUp = (memberId: number) => {
    setMembers((prev) =>
      prev.map((m) => (m.id === memberId ? { ...m, contacted: true } : m))
    );
    showToast("Sample follow-up noted. No message was sent.");
  };

  const scoped = members.filter(
    (m) => branch === "All branches" || m.branch === branch
  );
  const filteredMembers = scoped.filter(
    (m) =>
      (statusFilter === "All" || m.status === statusFilter) &&
      m.name.toLowerCase().includes(query.trim().toLowerCase())
  );
  const currentProfile = members.find((m) => m.id === selectedId) ?? null;
  const presentCount = scoped.filter((m) => m.present).length;
  const totalDue = scoped.reduce((sum, m) => sum + m.due, 0);
  const attentionQueue = scoped.filter(
    (m) => m.status !== "Active" || m.due > 0
  );
  const activeMsgMember =
    attentionQueue.find((m) => m.id === messageMemberId) || attentionQueue[0];

  const previewText = activeMsgMember
    ? language === "Hindi"
      ? `नमस्ते ${activeMsgMember.name.split(" ")[0]}! आपकी सदस्यता और बकाया राशि की जानकारी के लिए जिम से संपर्क करें।`
      : language === "Marathi"
      ? `नमस्कार ${activeMsgMember.name.split(" ")[0]}! तुमच्या सदस्यत्व आणि बाकी रकमेच्या माहितीसाठी जिमशी संपर्क साधा.`
      : `Hi ${activeMsgMember.name.split(" ")[0]}! Please contact IronCore Fitness about your membership and any pending dues.`
    : "";

  const activeTabIndex = Math.max(0, DEMO_TABS.indexOf(tab));
  const profileTabsList: readonly ProfileSubTab[] = [
    "Overview",
    "Payments",
    "Attendance",
  ];
  const activeProfileIndex = Math.max(0, profileTabsList.indexOf(profileTab));

  const searchInput = (
    <div className="ga-search">
      <Search size={16} aria-hidden="true" />
      <input
        aria-label="Search sample members"
        placeholder="Search by member name"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
    </div>
  );

  return (
    <div className="ga-demo-wrap ga-reveal">
      <div className="ga-demo-shell">
        <div className="ga-demo-top">
          <span className="ga-window-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="ga-demo-address">
            <ShieldCheck size={12} aria-hidden="true" />
            gymapra.com / product-demo
          </span>
          <span className="ga-sample">
            <i aria-hidden="true" /> Sample data
          </span>
        </div>

        <div className="ga-demo-layout">
          <aside className="ga-demo-side" aria-label="Demo sections">
            <div className="ga-workspace">
              <span className="ga-workspace-mark" aria-hidden="true">
                IC
              </span>
              <div>
                <b>IronCore Fitness</b>
                <small>Owner demo</small>
              </div>
            </div>
            <small className="ga-side-label">WORKSPACE</small>
            <div className="ga-demo-side-tabs">
              <span
                className="ga-side-indicator"
                aria-hidden="true"
                style={{
                  transform: `translate3d(0, calc(${activeTabIndex} * (100% + 4px)), 0)`,
                }}
              />
              {DEMO_TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={tab === t ? "selected" : ""}
                  aria-current={tab === t ? "page" : undefined}
                  onClick={() => chooseTab(t)}
                >
                  {TAB_ICON_MAP[t]}
                  <span>{t}</span>
                </button>
              ))}
            </div>
            <div className="ga-side-footer">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>Isolated demo</span>
            </div>
          </aside>

          <div className="ga-demo-main">
            <div className="ga-demo-toolbar">
              <div>
                <span className="ga-demo-crumb">Workspace / {tab}</span>
                <h3>
                  {currentProfile && tab === "Members"
                    ? "Member profile"
                    : tab}
                </h3>
              </div>

              <div className="ga-demo-controls">
                <select
                  aria-label="Demo branch"
                  value={branch}
                  onChange={(e) => {
                    setBranch(e.target.value);
                    setSelectedId(null);
                  }}
                >
                  {DEMO_BRANCHES.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="ga-iconbtn"
                  aria-label="Reset demo"
                  title="Reset demo"
                  onClick={resetDemo}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="ga-demo-mobile-tabs">
              <span
                className="ga-mobile-tab-indicator"
                aria-hidden="true"
                style={{
                  transform: `translate3d(${activeTabIndex * 100}%, 0, 0)`,
                }}
              />
              {DEMO_TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={tab === t}
                  onClick={() => chooseTab(t)}
                >
                  {TAB_ICON_MAP[t]}
                  <span>{t}</span>
                </button>
              ))}
            </div>

            <div className="ga-demo-content">
              {tab === "Dashboard" && (
                <div className="ga-fragment" key="tab-dashboard">
                  <div className="ga-demo-greeting">
                    <b>Welcome, Gym Owner.</b>
                    <span>Here&apos;s your gym at a glance.</span>
                  </div>

                  <div className="ga-kpis">
                    <div className="ga-kpi" style={{ "--kpi-i": 0 } as React.CSSProperties}>
                      <span>
                        <Users size={15} aria-hidden="true" />
                        Members
                      </span>
                      <strong>
                        <AnimatedNumber
                          value={scoped.length}
                          animate={!prefersReduced}
                        />
                      </strong>
                      <small>Sample workspace</small>
                    </div>
                    <div className="ga-kpi" style={{ "--kpi-i": 1 } as React.CSSProperties}>
                      <span>
                        <ScanLine size={15} aria-hidden="true" />
                        Today&apos;s check-ins
                      </span>
                      <strong>
                        <AnimatedNumber
                          value={presentCount}
                          animate={!prefersReduced}
                        />
                      </strong>
                      <small>Sample workspace</small>
                    </div>
                    <div className="ga-kpi" style={{ "--kpi-i": 2 } as React.CSSProperties}>
                      <span>
                        <Wallet size={15} aria-hidden="true" />
                        Pending dues
                      </span>
                      <strong>
                        <AnimatedNumber
                          value={totalDue}
                          formatter={formatMoneyINR}
                          animate={!prefersReduced}
                        />
                      </strong>
                      <small>Sample workspace</small>
                    </div>
                    <div className="ga-kpi" style={{ "--kpi-i": 3 } as React.CSSProperties}>
                      <span>
                        <Clock size={15} aria-hidden="true" />
                        Expiring soon
                      </span>
                      <strong>
                        <AnimatedNumber
                          value={
                            scoped.filter((m) => m.status === "Expiring").length
                          }
                          animate={!prefersReduced}
                        />
                      </strong>
                      <small>Sample workspace</small>
                    </div>
                  </div>

                  <div className="ga-demo-grid">
                    <div className="ga-panel">
                      <div className="ga-panel-head">
                        <b>Collection overview</b>
                        <span className="ga-mini-label">
                          Illustrative trend
                        </span>
                      </div>
                      <LandingChart id="demo" />
                      <div className="ga-demo-bars-wrap">
                        <span className="ga-demo-bars-title">
                          7-day check-in rhythm
                        </span>
                        <LandingMiniBars />
                      </div>
                    </div>

                    <div className="ga-panel">
                      <b>Needs your attention</b>
                      {attentionQueue.slice(0, 3).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          className="ga-attention"
                          onClick={() => {
                            setTab("Members");
                            setSelectedId(m.id);
                            setProfileTab("Overview");
                          }}
                        >
                          <span className="ga-avatar">{getInitials(m.name)}</span>
                          <span>
                            <strong>{m.name}</strong>
                            <small>
                              {m.status === "Active" ? "Pending dues" : m.status}
                            </small>
                          </span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </button>
                      ))}
                      <button
                        type="button"
                        className="ga-textbtn"
                        onClick={() => chooseTab("Follow-ups")}
                      >
                        View follow-ups{" "}
                        <ArrowRight size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {tab === "Members" && !currentProfile && (
                <div className="ga-fragment">
                  <div className="ga-listtools">
                    {searchInput}
                    <select
                      aria-label="Filter membership status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                    >
                      {["All", "Active", "Expiring", "Expired"].map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="ga-member-list">
                    {filteredMembers.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className="ga-member-row"
                        onClick={() => {
                          setSelectedId(m.id);
                          setProfileTab("Overview");
                        }}
                      >
                        <span className="ga-avatar">{getInitials(m.name)}</span>
                        <span className="ga-member-name">
                          <b>{m.name}</b>
                          <small>
                            {m.plan} · {m.branch}
                          </small>
                        </span>
                        <DemoStatusPill status={m.status} />
                        <span className="ga-member-due">
                          {formatMoneyINR(m.due)}
                          <small>Due</small>
                        </span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    ))}
                    {filteredMembers.length === 0 && (
                      <div className="ga-empty">No matching sample members.</div>
                    )}
                  </div>
                </div>
              )}

              {tab === "Members" && currentProfile && (
                <div className="ga-fragment">
                  <button
                    type="button"
                    className="ga-textbtn"
                    onClick={() => setSelectedId(null)}
                  >
                    ← Back to members
                  </button>

                  <div className="ga-panel ga-profile-head">
                    <span className="ga-avatar ga-avatar-big">
                      {getInitials(currentProfile.name)}
                    </span>
                    <div>
                      <h3>{currentProfile.name}</h3>
                      <small>{currentProfile.branch} · Sample member</small>
                    </div>
                    <DemoStatusPill status={currentProfile.status} />
                  </div>

                  <div className="ga-profile-tabs">
                    <span
                      className="ga-profile-tab-indicator"
                      aria-hidden="true"
                      style={{
                        transform: `translate3d(${activeProfileIndex * 100}%, 0, 0)`,
                      }}
                    />
                    {profileTabsList.map((pt) => (
                      <button
                        key={pt}
                        type="button"
                        aria-pressed={profileTab === pt}
                        onClick={() => setProfileTab(pt)}
                      >
                        {pt}
                      </button>
                    ))}
                  </div>

                  {profileTab === "Overview" ? (
                    <div className="ga-demo-grid">
                      <div className="ga-panel">
                        <small>Current membership</small>
                        <h3>{currentProfile.plan}</h3>
                        <DemoStatusPill status={currentProfile.status} />
                        <div className="ga-meter">
                          <i
                            style={{
                              width:
                                currentProfile.status === "Expired"
                                  ? "100%"
                                  : currentProfile.status === "Expiring"
                                  ? "86%"
                                  : "46%",
                            }}
                          />
                        </div>
                        <small>Membership validity · sample</small>
                        <button
                          type="button"
                          className="ga-textbtn"
                          onClick={() => {
                            setTab("Follow-ups");
                            setSelectedId(null);
                            setMessageMemberId(currentProfile.id);
                          }}
                        >
                          View follow-ups{" "}
                          <ArrowRight size={14} aria-hidden="true" />
                        </button>
                      </div>
                      <div className="ga-panel">
                        <small>Pending dues</small>
                        <h3>{formatMoneyINR(currentProfile.due)}</h3>
                        <small>Attendance visits</small>
                        <h3>{currentProfile.visits}</h3>
                      </div>
                    </div>
                  ) : profileTab === "Payments" ? (
                    <div className="ga-panel">
                      <small>Outstanding balance</small>
                      <h3>{formatMoneyINR(currentProfile.due)}</h3>
                      <p>
                        Illustrative payment summary. No payment is processed in
                        this demo.
                      </p>
                    </div>
                  ) : (
                    <div className="ga-panel">
                      <small>Member visits</small>
                      <h3>{currentProfile.visits} visits</h3>
                      <DemoStatusPill
                        status={
                          currentProfile.present ? "Present" : "Not checked in"
                        }
                      />
                      <div className="ga-calendar">
                        {Array.from({ length: 21 }, (_, idx) => (
                          <span
                            key={idx}
                            className={
                              idx < Math.min(currentProfile.visits, 21)
                                ? "visited"
                                : ""
                            }
                          >
                            {idx + 1}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === "Follow-ups" && (
                <div className="ga-fragment">
                  <div className="ga-kpis ga-kpis-three">
                    <div className="ga-kpi">
                      <span>Expiring</span>
                      <strong>
                        {
                          attentionQueue.filter((m) => m.status === "Expiring")
                            .length
                        }
                      </strong>
                    </div>
                    <div className="ga-kpi">
                      <span>Pending dues</span>
                      <strong>
                        {attentionQueue.filter((m) => m.due > 0).length}
                      </strong>
                    </div>
                    <div className="ga-kpi">
                      <span>Contact noted</span>
                      <strong>
                        {attentionQueue.filter((m) => m.contacted).length}
                      </strong>
                    </div>
                  </div>

                  <div className="ga-demo-grid">
                    <div className="ga-panel">
                      <b>Members requiring attention</b>
                      {attentionQueue.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          className={`ga-attention ${
                            activeMsgMember?.id === m.id ? "ga-selected" : ""
                          }`}
                          onClick={() => setMessageMemberId(m.id)}
                        >
                          <span className="ga-avatar">
                            {getInitials(m.name)}
                          </span>
                          <span>
                            <strong>{m.name}</strong>
                            <small>
                              {m.contacted
                                ? "Contact noted"
                                : `${m.status} · ${formatMoneyINR(m.due)} due`}
                            </small>
                          </span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </button>
                      ))}
                      {attentionQueue.length === 0 && (
                        <small>No sample follow-ups for this branch.</small>
                      )}
                    </div>

                    <div className="ga-panel">
                      <b>Message preview</b>
                      <div className="ga-lang">
                        {(["English", "Hindi", "Marathi"] as const).map(
                          (lang) => (
                            <button
                              key={lang}
                              type="button"
                              aria-pressed={language === lang}
                              onClick={() => setLanguage(lang)}
                            >
                              {lang}
                            </button>
                          )
                        )}
                      </div>
                      <div
                        className="ga-message"
                        key={`${activeMsgMember?.id ?? "none"}-${language}`}
                      >
                        {previewText || "Select a member to preview a message."}
                      </div>
                      <small>Manual messaging · no real recipient</small>
                      {activeMsgMember && (
                        <button
                          type="button"
                          className="ga-smallbtn"
                          disabled={activeMsgMember.contacted}
                          onClick={() => markFollowUp(activeMsgMember.id)}
                        >
                          {activeMsgMember.contacted
                            ? "Contact noted"
                            : "Mark sample contact"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {tab === "Attendance" && (
                <div className="ga-fragment">
                  <div className="ga-attendance-banner">
                    <div>
                      <small>Manual check-in</small>
                      <strong>
                        <AnimatedNumber
                          value={presentCount}
                          animate={!prefersReduced}
                        />{" "}
                        present today
                      </strong>
                    </div>
                    <span>
                      <Check size={16} aria-hidden="true" />
                      Live sample count
                    </span>
                  </div>

                  {searchInput}

                  <div className="ga-member-list">
                    {scoped
                      .filter((m) =>
                        m.name
                          .toLowerCase()
                          .includes(query.trim().toLowerCase())
                      )
                      .map((m) => (
                        <div className="ga-member-row" key={m.id}>
                          <span className="ga-avatar">
                            {getInitials(m.name)}
                          </span>
                          <span className="ga-member-name">
                            <b>{m.name}</b>
                            <small>
                              {m.plan} · {m.status}
                            </small>
                          </span>
                          {m.present ? (
                            <span className="ga-check-done ga-check-pop">
                              <Check size={15} aria-hidden="true" />
                              Checked in
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="ga-smallbtn"
                              disabled={m.status === "Expired"}
                              onClick={() => checkInMember(m.id)}
                            >
                              {m.status === "Expired"
                                ? "Expired plan"
                                : "Check in"}
                            </button>
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="ga-demo-bottom">
          <span>
            <Check size={14} aria-hidden="true" />
            Explore safely — changes stay in this demo.
          </span>
          <button type="button" onClick={resetDemo}>
            <span>Reset demo</span>
            <RotateCcw size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="ga-demo-caption">
        <span>
          <Smartphone size={16} aria-hidden="true" />
          Works on mobile, tablet &amp; desktop
        </span>
        <span>
          <Globe size={16} aria-hidden="true" />
          No account needed to explore
        </span>
      </div>
    </div>
  );
}
