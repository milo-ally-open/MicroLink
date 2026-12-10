import { z } from "zod";

/** Canonical MCP wire-input contracts shared by the Host and Core API adapters. */
const todoIdSchema = z.string().min(1).max(80);
const todoTitleSchema = z.string().trim().min(1).max(200);
const todoDescriptionSchema = z.string().max(5000);
const remoteConnectionIdSchema = z.string().min(1).max(80);
const remotePathSchema = z.string().min(1).max(4096);

export const workspaceMcpInputSchemas = {
  list_agents: z.object({}),
  send_message: z.object({
    target_agent_id: z.string().min(1).max(80),
    message: z.string().trim().min(1).max(20_000)
  }),
  workspace_todo_create: z.object({ title: todoTitleSchema, description: todoDescriptionSchema.optional() }),
  workspace_todo_list: z.object({
    query: z.string().trim().max(200).optional(),
    status: z.enum(["open", "in_progress", "done"]).optional(),
    limit: z.number().int().min(1).max(100).default(50)
  }),
  workspace_todo_get: z.object({ todo_id: todoIdSchema }),
  workspace_todo_update: (message = "Provide a workspace todo field to update.") => z.object({
    todo_id: todoIdSchema,
    title: todoTitleSchema.optional(),
    description: todoDescriptionSchema.optional()
  }).refine((value) => value.title !== undefined || value.description !== undefined, message),
  workspace_todo_claim_next: z.object({}),
  workspace_todo_complete: z.object({ todo_id: todoIdSchema }),
  workspace_todo_release: z.object({ todo_id: todoIdSchema }),
  workspace_todo_reopen: z.object({ todo_id: todoIdSchema }),
  workspace_todo_delete: z.object({ todo_id: todoIdSchema }),
  ask_user_question: z.object({
    question: z.string().trim().min(1).max(2000),
    options: z.array(z.object({
      label: z.string().trim().min(1).max(200),
      description: z.string().trim().max(500).optional()
    })).max(8).optional(),
    allow_custom: z.boolean().optional()
  }),
  workspace_remote_list_directory: z.object({ connection_id: remoteConnectionIdSchema, path: remotePathSchema }),
  workspace_remote_read_file: z.object({ connection_id: remoteConnectionIdSchema, path: remotePathSchema }),
  workspace_remote_write_file: z.object({ connection_id: remoteConnectionIdSchema, path: remotePathSchema, content: z.string().max(5 * 1024 * 1024) }),
  workspace_remote_exec: z.object({
    connection_id: remoteConnectionIdSchema,
    cwd: remotePathSchema,
    command: z.string().trim().min(1).max(12_000)
  }),
  vibestudio_plugin_list: z.object({}),
  vibestudio_plugin_get: z.object({ plugin_id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/) }),
  vibestudio_plugin_create: z.object({ plugin_id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/), name: z.string().trim().min(1).max(80), description: z.string().trim().max(400) }),
  vibestudio_plugin_update: z.object({ plugin_id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/), name: z.string().trim().min(1).max(80).optional(), description: z.string().trim().max(400).optional() }).refine((value) => value.name !== undefined || value.description !== undefined, "Provide a name or description to update."),
  vibestudio_plugin_set_enabled: z.object({ plugin_id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/), enabled: z.boolean() }),
  vibestudio_plugin_remove: z.object({ plugin_id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/) }),
  vibestudio_plugin_refresh: z.object({ plugin_id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/) })
} as const;

/** Complete schema map used at the authenticated Core API boundary. */
export function createWorkspaceMcpInputSchemaMap(todoUpdateMessage?: string) {
  return {
    list_agents: workspaceMcpInputSchemas.list_agents,
    send_message: workspaceMcpInputSchemas.send_message,
    workspace_todo_create: workspaceMcpInputSchemas.workspace_todo_create,
    workspace_todo_list: workspaceMcpInputSchemas.workspace_todo_list,
    workspace_todo_get: workspaceMcpInputSchemas.workspace_todo_get,
    workspace_todo_update: workspaceMcpInputSchemas.workspace_todo_update(todoUpdateMessage),
    workspace_todo_claim_next: workspaceMcpInputSchemas.workspace_todo_claim_next,
    workspace_todo_complete: workspaceMcpInputSchemas.workspace_todo_complete,
    workspace_todo_release: workspaceMcpInputSchemas.workspace_todo_release,
    workspace_todo_reopen: workspaceMcpInputSchemas.workspace_todo_reopen,
    workspace_todo_delete: workspaceMcpInputSchemas.workspace_todo_delete,
    ask_user_question: workspaceMcpInputSchemas.ask_user_question,
    workspace_remote_list_directory: workspaceMcpInputSchemas.workspace_remote_list_directory,
    workspace_remote_read_file: workspaceMcpInputSchemas.workspace_remote_read_file,
    workspace_remote_write_file: workspaceMcpInputSchemas.workspace_remote_write_file,
    workspace_remote_exec: workspaceMcpInputSchemas.workspace_remote_exec,
    vibestudio_plugin_list: workspaceMcpInputSchemas.vibestudio_plugin_list,
    vibestudio_plugin_get: workspaceMcpInputSchemas.vibestudio_plugin_get,
    vibestudio_plugin_create: workspaceMcpInputSchemas.vibestudio_plugin_create,
    vibestudio_plugin_update: workspaceMcpInputSchemas.vibestudio_plugin_update,
    vibestudio_plugin_set_enabled: workspaceMcpInputSchemas.vibestudio_plugin_set_enabled,
    vibestudio_plugin_remove: workspaceMcpInputSchemas.vibestudio_plugin_remove,
    vibestudio_plugin_refresh: workspaceMcpInputSchemas.vibestudio_plugin_refresh
  };
}
