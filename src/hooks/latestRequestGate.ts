export function latestRequestGate() {
  let latestToken = 0;
  return {
    begin(): number {
      latestToken += 1;
      return latestToken;
    },
    isLatest(token: number): boolean {
      return token === latestToken;
    },
    next() {
      latestToken += 1;
      const token = latestToken;
      return () => token === latestToken;
    },
    isCurrent(token: number) {
      return token === latestToken;
    },
    invalidate() {
      latestToken += 1;
    },
  };
}
