export function latestRequestGate() {
  let latestId = 0;
  return {
    begin(): number {
      latestId += 1;
      return latestId;
    },
    isLatest(token: number): boolean {
      return token === latestId;
    },
  };
}
