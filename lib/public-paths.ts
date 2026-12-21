export const PUBLIC_INSTALL_PATHS = new Set(["/manifest.webmanifest", "/sw.js"]);

export function isPublicInstallPath(path: string): boolean {
  return PUBLIC_INSTALL_PATHS.has(path);
}
