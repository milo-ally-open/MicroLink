import type { RemoteConnectionProfile } from "../../shared/contracts/workspace";
import { SqliteDatabase } from "./SqliteDatabase";

/** Persists public host metadata separately from encrypted authentication material. */
export class SqliteRemoteConnectionRepository {
  constructor(private readonly database: SqliteDatabase) {}

  list(): RemoteConnectionProfile[] {
    const rows = this.database.connection.prepare("SELECT id, profile_json AS profileJson, encrypted_secret AS encryptedSecret FROM remote_connections ORDER BY rowid").all() as Array<{ id: string; profileJson: string; encryptedSecret?: Uint8Array | null }>;
    return rows.flatMap((row) => {
      try {
        const profile = JSON.parse(row.profileJson) as RemoteConnectionProfile;
        return [{ ...profile, id: row.id, credentialStored: Boolean(row.encryptedSecret?.byteLength) }];
      } catch { return []; }
    });
  }

  get(id: string): RemoteConnectionProfile | null {
    return this.list().find((profile) => profile.id === id) ?? null;
  }

  getEncryptedSecret(id: string): Buffer | null {
    const row = this.database.connection.prepare("SELECT encrypted_secret AS encryptedSecret FROM remote_connections WHERE id = ?").get(id) as { encryptedSecret?: Uint8Array | null } | undefined;
    return row?.encryptedSecret?.byteLength ? Buffer.from(row.encryptedSecret) : null;
  }

  save(profile: RemoteConnectionProfile, encryptedSecret: Buffer | null): void {
    this.database.connection.prepare("INSERT INTO remote_connections (id, profile_json, encrypted_secret) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET profile_json = excluded.profile_json, encrypted_secret = excluded.encrypted_secret")
      .run(profile.id, JSON.stringify(profile), encryptedSecret);
  }

  delete(id: string): void {
    this.database.connection.prepare("DELETE FROM remote_connections WHERE id = ?").run(id);
  }
}
