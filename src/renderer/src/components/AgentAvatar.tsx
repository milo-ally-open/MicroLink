import { useState } from "react";
import type { AgentConfiguration } from "@shared/contracts/agent";
import type { UserProfile } from "../model";
import { AgentBrandLogo } from "./AgentBrandLogo";
import { useI18n } from "../i18n";

export function AgentAvatar({ agent, className = "agent-avatar" }: { agent: Pick<AgentConfiguration, "id" | "harnessId" | "name" | "avatar"> & { harnessName?: string }; className?: string }) {
  const [failedAvatar, setFailedAvatar] = useState("");
  const hasCustomAvatar = Boolean(agent.avatar) && failedAvatar !== agent.avatar;
  return (
    <span className={`${className} agent-${agent.harnessId}`} title={agent.name}>
      {hasCustomAvatar ? <img className="agent-custom-avatar" src={agent.avatar} alt="" aria-hidden="true" onError={() => setFailedAvatar(agent.avatar ?? "")} /> : <AgentBrandLogo harnessId={agent.harnessId} name={agent.harnessName ?? agent.name} />}
    </span>
  );
}

export function UserAvatar({ profile, className = "user-avatar" }: { profile: UserProfile; className?: string }) {
  const { t } = useI18n();
  const [failedAvatar, setFailedAvatar] = useState("");
  const hasCustomAvatar = Boolean(profile.avatar) && failedAvatar !== profile.avatar;
  return (
    <span className={className} title={profile.name}>
      {hasCustomAvatar ? <img src={profile.avatar} alt="" aria-hidden="true" onError={() => setFailedAvatar(profile.avatar)} /> : profile.name.slice(0, 1) || t("youInitial")}
    </span>
  );
}
