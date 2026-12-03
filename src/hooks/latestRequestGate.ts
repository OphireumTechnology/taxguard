export function latestRequestGate() {
  let seq = 0;
  return {
    begin(): number {
      seq += 1;
      return seq;
    },
    isLatest(ticket: number): boolean {
      return ticket === seq;
    },
    next() {
      seq += 1;
      const ticket = seq;
      return {
        isLatest: () => ticket === seq,
        ticket,
      };
    },
    invalidate() {
      seq += 1;
    },
  };
}
