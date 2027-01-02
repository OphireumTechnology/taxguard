import { setTimeout as sleep } from 'node:timers/promises';

/** Client.end waits for the socket, not the PostgreSQL backend to disappear from pg_stat_activity.
 *  Poll only after owned clients and pool have ended; a genuine surviving backend still fails.
 *  No pg_terminate_backend or test suppression. The caller owns the probe and closes it in finally.
 */
export async function waitForDatabaseDisconnect(readCount:()=>Promise<number>,
  options:{timeoutMs?:number;intervalMs?:number;now?:()=>number;pause?:(ms:number)=>Promise<unknown>}={}):Promise<number> {
  const timeout=options.timeoutMs??5_000, interval=options.intervalMs??50;
  const now=options.now??(()=>performance.now()),pause=options.pause??sleep;
  if (!Number.isFinite(timeout)||timeout<0||!Number.isFinite(interval)||interval<=0) throw new Error('TEST_DATABASE_INVALID_DISCONNECT_WAIT');
  const deadline=now()+timeout;
  for (;;) {
    const count=await readCount();
    if (!Number.isSafeInteger(count)||count<0) throw new Error('TEST_DATABASE_INVALID_CONNECTION_COUNT');
    const remaining=deadline-now();
    if (count===0||remaining<=0) return count;
    await pause(Math.min(interval,remaining));
  }
}
