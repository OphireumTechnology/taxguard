export interface RequestGate {
  begin(): number;
  isLatest(requestId: number): boolean;
  invalidate(): void;
}

export function latestRequestGate(): RequestGate {
  let current = 0;
  return {
    begin() {
      current += 1;
      return current;
    },
    isLatest(requestId: number) {
      return requestId === current;
    },
    invalidate() {
      current += 1;
    },
  };
}
