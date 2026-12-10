import type { HarnessId } from "@shared/contracts/harness";
import codexMark from "../assets/openai-chatgpt-mark.png";
import deepseekMark from "../assets/deepseek-mark.svg";

/** Only the seeded Harnesses ship artwork; everything else gets an initial badge. */
const HARNESS_MARKS: Record<string, string> = {
  codex: codexMark,
  deepseek: deepseekMark
};

export function AgentBrandLogo({ harnessId, name }: { harnessId: HarnessId; name?: string }) {
  const mark = HARNESS_MARKS[harnessId];
  if (mark) return <img className={`agent-brand-mark agent-brand-mark-${harnessId}`} src={mark} alt="" aria-hidden="true" />;
  const initial = (name ?? harnessId).trim().slice(0, 1).toUpperCase() || "?";
  return <span className="agent-brand-mark agent-brand-initial" aria-hidden="true">{initial}</span>;
}
