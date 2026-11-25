import { Check } from "lucide-react";

export function Toast({ message }: { message: string }) {
  if (!message) return null;
  return <div className="toast"><span><Check size={13} /></span>{message}</div>;
}
