/** Mirrors the static skeleton in index.html so the hand-off is seamless. */
export function Skeleton() {
  return (
    <div className="skeleton" data-testid="skeleton" aria-busy="true" aria-label="読み込み中">
      <div className="sk-header">
        <div className="sk sk-seg" />
        <div className="sk sk-avatar" />
      </div>
      <div className="sk-list">
        {[78, 56, 88, 64, 72, 48].map((w, i) => (
          <div className="sk-card" key={i}>
            <div className="sk sk-dot" />
            <div className="sk-lines">
              <div className="sk sk-line" style={{ width: `${w}%` }} />
              <div className="sk sk-line short" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
