/** Public contract shared by package plugins, Electron Main, and the Renderer. */
export type PluginIconId = "puzzle" | "globe" | "folder" | "terminal" | "sparkles" | "file";

/** A package panel can provide its own sandboxed web entry or use a first-party host surface. */
export interface PluginPanelDefinition {
  id: string;
  title: string;
  description: string;
  icon: PluginIconId;
  entry?: string;
  /** First-party adapters for existing trusted Electron surfaces. Not accepted from user packages. */
  hostView?: "browser" | "terminal";
}

/** Declarative association between one detailed Skill and a set of MCP tools. */
export interface PluginMcpGroup {
  id: string;
  name: string;
  description: string;
  toolIds: string[];
}

/** Metadata is stored in package.json#microlink; executable code is package.json#main. */
export interface PluginManifest {
  apiVersion: 1;
  id: string;
  name: string;
  version: string;
  description: string;
  icon: PluginIconId;
  main: string;
  panels: PluginPanelDefinition[];
  skillsDirectory?: string;
  mcpGroups?: PluginMcpGroup[];
  dependencies?: string[];
  builtIn?: boolean;
}

export interface PluginMcpToolDefinition {
  id: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  pluginId: string;
}

/** Renderer-facing projection; absolute paths and executable handler code stay in Main. */
export interface PluginDescriptor extends PluginManifest {
  enabled: boolean;
  status: "starting" | "running" | "stopped" | "invalid" | "error";
  error?: string;
  mcpTools?: PluginMcpToolDefinition[];
}

export interface PluginCatalogSnapshot {
  revision: number;
  plugins: PluginDescriptor[];
}

export type PluginRuntimeEvent =
  | { type: "log"; pluginId: string; level: "info" | "warn" | "error"; message: string; createdAt: number }
  | { type: "changed"; catalog: PluginCatalogSnapshot };
