import React from 'react';

/** Says that something could not be loaded, so that an empty list is never read as "there is nothing". */
export function LoadFailure({ what, retry }: { what: string; retry: () => void }) {
  return <p role="alert">{what} could not be loaded. <button type="button" onClick={retry}>Retry loading</button></p>;
}
