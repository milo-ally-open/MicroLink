import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { ImagePlus, Trash2, X } from "lucide-react";
import type { UserProfile } from "../model";
import { useI18n } from "../i18n";
import { ChoicePicker } from "./ChoicePicker";

interface Props {
  open: boolean;
  profile: UserProfile;
  onClose: () => void;
  onSave: (profile: UserProfile) => void;
}

export function UserProfileDialog({ open, profile, onClose, onSave }: Props) {
  const { language, setLanguage, t } = useI18n();
  const [name, setName] = useState(profile.name);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(["本机用户", "Local user", "ローカルユーザー"].includes(profile.name) ? t("localUser") : profile.name);
    setAvatar(profile.avatar);
    setError("");
  }, [open, profile]);

  if (!open) return null;

  const chooseAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
      setError(t("imageTypes"));
      return;
    }
    if (file.size > 1024 * 1024) {
      setError(t("avatarSizeLimit"));
      return;
    }
    try {
      setAvatar(await readImage(file));
      setError("");
    } catch {
      setError(t("avatarReadFailed"));
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim().replace(/[\r\n]+/g, " ").slice(0, 60);
    if (!trimmed) {
      setError(t("profileNameRequired"));
      return;
    }
    onSave({ name: trimmed, avatar });
    onClose();
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form className="profile-dialog modal-panel" role="dialog" aria-modal="true" aria-labelledby="profile-dialog-title" onSubmit={submit}>
        <header className="modal-header"><div><span className="eyebrow">{t("profileEyebrow")}</span><h2 id="profile-dialog-title">{t("profileHeading")}</h2><p>{t("profileSubheading")}</p></div><button type="button" className="icon-button" onClick={onClose} aria-label={t("close")}><X size={17} /></button></header>
        <div className="profile-dialog-body">
          <label className="profile-name-field"><span>{t("userName")}</span><input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} autoFocus placeholder={t("namePrompt")} /></label>
          <div className="profile-name-field"><label htmlFor="profile-language">{t("language")}</label><ChoicePicker id="profile-language" value={language} options={[{ value: "zh-CN", name: t("chinese") }, { value: "ja", name: t("japanese") }, { value: "en", name: t("english") }]} onChange={(value) => setLanguage(value as "zh-CN" | "ja" | "en")} /><small>{t("languageHint")}</small></div>
          <div className="profile-avatar-editor">
            {avatar ? <img src={avatar} alt={t("avatarPreview")} onError={() => setAvatar("")} /> : <span>{name.trim().slice(0, 1) || t("youInitial")}</span>}
            <div><b>{t("personalAvatar")}</b><small>{t("avatarDescription")}</small><div className="profile-avatar-actions"><label className="secondary-button"><ImagePlus size={14} />{avatar ? t("changeAvatar") : t("uploadAvatar")}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => void chooseAvatar(event)} /></label>{avatar && <button type="button" className="secondary-button" onClick={() => setAvatar("")}><Trash2 size={13} />{t("removeAvatar")}</button>}</div></div>
          </div>
          {error && <div className="form-error profile-form-error">{error}</div>}
        </div>
        <footer className="modal-footer"><span>{t("localOnly")}</span><button className="primary-button" type="submit">{t("saveProfile")}</button></footer>
      </form>
    </div>
  );
}

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Invalid image"));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image"));
    reader.readAsDataURL(file);
  });
}
