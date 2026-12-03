export interface BookkeeperSnapshot {
  assignedClients?: Array<Record<string, any>>;
  workqueue?: Array<Record<string, any>>;
  reconciliations?: Array<Record<string, any>>;
  summary?: Record<string, any>;
  generatedAt?: string;
  [key: string]: any;
}
