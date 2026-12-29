export default function FeedbackHeader({ title, onLogout, children }) {
  return (
    <header className="header-bar">
      <div className="header-left">
        <span><strong>STAGE ONE EDUCATION</strong> <span className="header-separator">|</span> <span className="header-page-name">{title}</span></span>
      </div>
      <div className="header-center"></div>
      <div className="header-right">
        {children}
        {onLogout && (
          <button type="button" className="logout-btn" onClick={onLogout} title="Logout">
            Logout
          </button>
        )}
      </div>
    </header>
  )
}
