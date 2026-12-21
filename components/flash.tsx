export function Flash({ error, notice }: { error?: string; notice?: string }) {
  if (error) return <p className="form-error" id="page-flash" role="alert">{error}</p>;
  if (notice) return <p className="form-notice" id="page-flash">{notice}</p>;
  return null;
}
