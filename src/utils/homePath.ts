const HOME_PATHS = new Set(['/', '/index', '/(tabs)']);

export function isHomePath(
  pathname: string | null | undefined,
): boolean {
  if (!pathname) return false;
  return HOME_PATHS.has(pathname);
}
