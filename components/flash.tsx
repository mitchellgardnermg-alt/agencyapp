export function Flash({ error, notice }: { error?: string; notice?: string }) {
  if (error) return <p className="form-error">{error}</p>;
  if (notice) return <p className="form-notice">{notice}</p>;
  return null;
}
