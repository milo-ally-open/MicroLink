import { useEffect, useRef, useState } from "react";
import brandMarkUrl from "../assets/brand-mark.png";
import { useI18n } from "../i18n";

export function StartupSplash({ ready }: { ready: boolean }) {
  const { t } = useI18n();
  const [leaving, setLeaving] = useState(false);
  const [visible, setVisible] = useState(true);
  const mountedAt = useRef(Date.now());

  useEffect(() => {
    if (!ready) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const minimumDuration = reducedMotion ? 600 : 3200;
    const remaining = Math.max(0, minimumDuration - (Date.now() - mountedAt.current));
    const timer = window.setTimeout(() => setLeaving(true), remaining);
    return () => window.clearTimeout(timer);
  }, [ready]);

  if (!visible) return null;
  return <div className={`startup-splash${leaving ? " is-leaving" : ""}`} aria-hidden="true" onAnimationEnd={(event) => {
    if (event.target === event.currentTarget && leaving) setVisible(false);
  }}>
    <div className="startup-splash-content">
      <div className="startup-logo-stage"><span className="startup-logo-orbit" /><span className="startup-logo-orbit startup-logo-orbit-secondary" /><span className="startup-logo-glass"><img src={brandMarkUrl} alt="" /></span></div>
      <strong>Vibe Studio</strong>
      <small>{t("splashTagline")}</small>
      <i className="startup-progress"><span /></i>
    </div>
  </div>;
}
