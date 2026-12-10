/** Public contract shared by package plugins, Electron Main, and the Renderer. */
/** A built-in icon, a short user-designed glyph/emoji, or an in-package icon asset path. */
export type PluginIcon = string;

/** A package panel can provide its own sandboxed web entry or use a first-party host surface. */
export interface PluginPanelDefinition {
  id: string;
  title: string;
  description: string;
  icon: PluginIcon;
  entry?: string;
  /** Host-provided renderer adapter selected by the corresponding first-party package. */
  hostView?: "browser" | "terminal";
}

/** Renderer code is loaded as an ESM module by the Vibe Studio shell at runtime. */
export interface PluginRendererDefinition {
  entry: string;
}

/** Declarative association between one detailed Skill and a set of MCP tools. */
export interface PluginMcpGroup {
  id: string;
  name: string;
  description: string;
  toolIds: string[];
}

/** Metadata is stored in package.json#vibestudio; executable code is package.json#main. */
export interface PluginManifest {
  apiVersion: 1;
  /** Enables strict package-level renderer/backend/MCP contract checks for new package scaffolds. */
  packageContractVersion?: 1;
  id: string;
  name: string;
  version: string;
  description: string;
  icon: PluginIcon;
  main: string;
  /** Optional hot-loaded user interface module; legacy iframe panels remain supported. */
  renderer?: PluginRendererDefinition;
  panels: PluginPanelDefinition[];
  skillsDirectory?: string;
  mcpGroups?: PluginMcpGroup[];
  dependencies?: string[];
  /** HTTPS origins this plugin may request the trusted VibeStudio Browser view to open. */
  browserOrigins?: string[];
  builtIn?: boolean;
}

export interface PluginMcpToolDefinition {
  id: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  pluginId: string;
}

export interface PluginRuntimeLog {
  level: "info" | "warn" | "error";
  message: string;
  createdAt: number;
}

/** Renderer-facing projection; absolute paths and executable handler code stay in Main. */
export interface PluginDescriptor extends PluginManifest {
  enabled: boolean;
  status: "starting" | "running" | "stopped" | "invalid" | "error";
  error?: string;
  /** Recent backend diagnostics for the plugin settings view. */
  logs?: PluginRuntimeLog[];
  mcpTools?: PluginMcpToolDefinition[];
  /** Changes only when this package's files are refreshed, not on log/status updates. */
  rendererRevision?: number;
}

export interface PluginCatalogSnapshot {
  revision: number;
  plugins: PluginDescriptor[];
}

export type PluginRuntimeEvent =
  | { type: "log"; pluginId: string; level: "info" | "warn" | "error"; message: string; createdAt: number }
  | { type: "browser-open-request"; pluginId: string; url: string }
  | { type: "changed"; catalog: PluginCatalogSnapshot };
