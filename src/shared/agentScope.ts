/**
 * How a workspace's folders are declared to an ACP server.
 *
 * ACP only expands the session filesystem scope through `additionalDirectories`,
 * and only when the agent advertises `sessionCapabilities.additionalDirectories`.
 * Everything else stays undeclared: the Harness may still reach it by absolute
 * path, but that is the Harness's own policy, not something the client granted.
 */
export interface DeclaredSessionScope {
  cwd: string;
  additionalDirectories: string[];
  undeclaredDirectories: string[];
}

export function declareSessionScope(paths: string[], supportsAdditionalDirectories: boolean): DeclaredSessionScope {
  const [cwd = "", ...rest] = paths;
  if (!supportsAdditionalDirectories) {
    return { cwd, additionalDirectories: [], undeclaredDirectories: [...rest] };
  }
  return { cwd, additionalDirectories: [...rest], undeclaredDirectories: [] };
}
