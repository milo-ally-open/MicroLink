import type { ApplicationDataCommand, PersistedAppData } from "../../../shared/contracts/application";

/** Read and update persisted business state owned by Core. */
export interface ApplicationDataPort {
  load(): PersistedAppData | null;
  execute(command: ApplicationDataCommand): PersistedAppData;
}
