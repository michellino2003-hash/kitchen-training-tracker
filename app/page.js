function Icon({ children }) {
  return (
    <svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export default function Page() {
  return (
    <>
      <header className="hdr">
        <div className="hdr-in">
          <div className="brand">
            <div className="logo" aria-hidden="true">KC</div>
            <div>
              <div className="eyebrow">Kitchen crew training</div>
              <div className="htitle" id="hdr-title">Kitchen Crew Tracker</div>
            </div>
          </div>
          <div className="hdr-actions">
            <button type="button" className="btn primary sm" id="hdr-add">Add trainee</button>
          </div>
        </div>
      </header>
      <main className="wrap" id="app">
        <div className="card empty-note" data-testid="loading">Loading the crew roster…</div>
      </main>
      <nav className="nav" aria-label="Main">
        <button type="button" className="tab" data-tab="dashboard">
          <Icon><path d="M4 7h16M4 12h16M4 17h10" /></Icon>
          Team
        </button>
        <button type="button" className="tab" data-tab="week">
          <Icon><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /></Icon>
          This week
        </button>
        <button type="button" className="tab" data-tab="analysis">
          <Icon><path d="M5 19V9M12 19V5M19 19v-7" /></Icon>
          Analysis
        </button>
        <button type="button" className="tab" data-tab="add">
          <Icon><path d="M12 5v14M5 12h14" /></Icon>
          Add trainee
        </button>
      </nav>
      <div id="overlay"></div>
    </>
  );
}
