import path from "node:path";
import type { AgentSkillDescriptor } from "../../../../shared/contracts/skills.ts";

export interface HarnessSkillRoot {
  path: string;
  source: AgentSkillDescriptor["source"];
  identity: string;
  sourceName?: string;
  sourceVersion?: string;
}

export function uniqueHarnessSkillRoots(roots: HarnessSkillRoot[]): HarnessSkillRoot[] {
  return [...new Map(roots.map((root) => [`${root.source}:${root.identity}`, { ...root, path: path.resolve(root.path) }])).values()];
}
