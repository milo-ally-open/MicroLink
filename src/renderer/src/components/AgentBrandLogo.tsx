import type { HarnessId } from "@shared/types";
import codexMark from "../assets/openai-mark.svg";
import deepseekMark from "../assets/deepseek-mark.svg";

const AGENT_MARKS: Record<HarnessId, string> = {
  codex: codexMark,
  deepseek: deepseekMark
};

export function AgentBrandLogo({ harnessId }: { harnessId: HarnessId }) {
  return <img className={`agent-brand-mark agent-brand-mark-${harnessId}`} src={AGENT_MARKS[harnessId]} alt="" aria-hidden="true" />;
}
