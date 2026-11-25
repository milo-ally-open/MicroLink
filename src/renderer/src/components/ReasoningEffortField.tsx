import type { AgentModelCatalog, HarnessId, ReasoningEffort } from "@shared/types";
import { useI18n } from "../i18n";
import { ChoicePicker, type ChoicePickerOption } from "./ChoicePicker";

interface Props {
  harnessId: HarnessId;
  agentId: string;
  value: ReasoningEffort;
  catalog?: AgentModelCatalog | null;
  onChange: (value: ReasoningEffort) => void;
  className: string;
  loading?: boolean;
}

export function ReasoningEffortField({ harnessId, agentId, value, catalog, onChange, className, loading = false }: Props) {
  const { t } = useI18n();
  const serverOption = harnessId === "deepseek" ? catalog?.reasoningOption : null;
  const options: ChoicePickerOption[] = [{ value: "", name: t("inheritHarnessEffort"), description: t("providerDefaultEffort") }];

  if (harnessId === "codex") {
    options.push(
      { value: "low", name: t("effortLow") },
      { value: "medium", name: t("effortMedium") },
      { value: "high", name: t("effortHigh") },
      { value: "xhigh", name: t("effortExtraHigh") }
    );
  } else if (serverOption?.advertised) {
    options.push(...serverOption.options.filter((option) => option.value !== "").map((option) => ({
      value: option.value,
      name: option.name,
      ...(option.description ? { description: option.description } : {})
    })));
  }

  if (value && !options.some((option) => option.value === value)) {
    options.push({ value, name: `${t("unsupportedEffort")} · ${value}` });
  }

  const help = harnessId === "deepseek" && loading
    ? t("loadingEffortOptions")
    : harnessId === "deepseek" && catalog && !serverOption?.advertised
      ? t("effortNotAvailableForModel")
      : "";
  return (
    <label className={`${className} reasoning-effort-field`}>
      <span>{t("inferenceEffort")}</span>
      <ChoicePicker id={`reasoning-effort-${agentId}`} value={value} options={options} onChange={(next) => onChange(next as ReasoningEffort)} />
      {help && <small className="reasoning-effort-help">{help}</small>}
    </label>
  );
}
