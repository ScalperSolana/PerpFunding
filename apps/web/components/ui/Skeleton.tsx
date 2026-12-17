import ds from "./ds.module.css";

/**
 * A screen's shape while the network loads (design system §1 rule 5): a summary strip of `cells`
 * and a panel of `rows`, with blocks where the figures will be and the reason in words.
 */
export function ScreenSkeleton({
  note,
  cells = 4,
  rows = 3,
}: {
  note: string;
  cells?: number;
  rows?: number;
}) {
  return (
    <div className={ds.skelScreen} aria-busy="true">
      <div className={ds.strip} aria-hidden="true">
        {Array.from({ length: cells }, (_, i) => (
          <div key={i} className={ds.cell}>
            <span className={`skeleton ${ds.skelLabel}`} />
            <span className={`skeleton ${ds.skelValue}`} />
          </div>
        ))}
      </div>
      <div className={ds.panel}>
        <div className={ds.skelRows} aria-hidden="true">
          {Array.from({ length: rows }, (_, i) => (
            <span key={i} className="skeleton" style={{ width: `${88 - i * 14}%` }} />
          ))}
        </div>
        <p className={ds.skelNote} role="status">
          {note}
        </p>
      </div>
    </div>
  );
}
