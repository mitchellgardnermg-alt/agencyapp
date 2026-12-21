"use client";

import { createContext, useActionState, useContext } from "react";
import type { ProfileActionState } from "@/lib/domain/profile";

const FieldErrors = createContext<Record<string, string>>({});
const Pending = createContext(false);

export function ProfileForm({
  action,
  children,
  className = "card form",
}: {
  action: (state: ProfileActionState, formData: FormData) => Promise<ProfileActionState>;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {} as ProfileActionState);
  return (
    <form action={formAction} className={className}>
      <FieldErrors.Provider value={state.fieldErrors ?? {}}>
        <Pending.Provider value={pending}>
          {state.formError && <p className="form-error wide2" role="alert">{state.formError}</p>}
          {children}
        </Pending.Provider>
      </FieldErrors.Provider>
    </form>
  );
}

export function FieldError({ name }: { name: string }) {
  const message = useContext(FieldErrors)[name];
  if (!message) return null;
  return <span className="field-error">{message}</span>;
}

export function SaveButton({ children }: { children: React.ReactNode }) {
  const pending = useContext(Pending);
  return <button className="primary" type="submit" disabled={pending}>{pending ? "Saving…" : children}</button>;
}
